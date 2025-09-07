import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

export interface NetworkConfig {
    vpcCidr: string;
    region: string;
    availabilityZones: string[];
    publicSubnets: string[];
    privateSubnets: string[];
    dbSubnets: string[];
}

export interface NetworkResources {
    vpc: aws.ec2.Vpc;
    internetGateway: aws.ec2.InternetGateway;
    natGateway: aws.ec2.NatGateway;
    publicSubnets: aws.ec2.Subnet[];
    privateSubnets: aws.ec2.Subnet[];
    dbSubnets: aws.ec2.Subnet[];
    publicRouteTable: aws.ec2.RouteTable;
    privateRouteTable: aws.ec2.RouteTable;
    dbRouteTable: aws.ec2.RouteTable;
    eip: aws.ec2.Eip;
}

export function createNetwork(config: NetworkConfig, tags: Record<string, string>): NetworkResources {
    // VPC
    const vpc = new aws.ec2.Vpc("genesis3d-vpc", {
        cidrBlock: config.vpcCidr,
        enableDnsHostnames: true,
        enableDnsSupport: true,
        tags: {
            ...tags,
            Name: "genesis3d-vpc",
        },
    });

    // Internet Gateway
    const internetGateway = new aws.ec2.InternetGateway("genesis3d-igw", {
        vpcId: vpc.id,
        tags: {
            ...tags,
            Name: "genesis3d-igw",
        },
    });

    // Elastic IP for NAT Gateway
    const eip = new aws.ec2.Eip("genesis3d-nat-eip", {
        domain: "vpc",
        tags: {
            ...tags,
            Name: "genesis3d-nat-eip",
        },
    });

    // Public Subnets
    const publicSubnets = config.publicSubnets.map((cidr, index) => 
        new aws.ec2.Subnet(`genesis3d-public-subnet-${index + 1}`, {
            vpcId: vpc.id,
            cidrBlock: cidr,
            availabilityZone: config.availabilityZones[index],
            mapPublicIpOnLaunch: true,
            tags: {
                ...tags,
                Name: `genesis3d-public-subnet-${index + 1}`,
                Type: "public",
            },
        })
    );

    // Private Subnets
    const privateSubnets = config.privateSubnets.map((cidr, index) =>
        new aws.ec2.Subnet(`genesis3d-private-subnet-${index + 1}`, {
            vpcId: vpc.id,
            cidrBlock: cidr,
            availabilityZone: config.availabilityZones[index],
            tags: {
                ...tags,
                Name: `genesis3d-private-subnet-${index + 1}`,
                Type: "private",
            },
        })
    );

    // Database Subnets
    const dbSubnets = config.dbSubnets.map((cidr, index) =>
        new aws.ec2.Subnet(`genesis3d-db-subnet-${index + 1}`, {
            vpcId: vpc.id,
            cidrBlock: cidr,
            availabilityZone: config.availabilityZones[index],
            tags: {
                ...tags,
                Name: `genesis3d-db-subnet-${index + 1}`,
                Type: "database",
            },
        })
    );

    // NAT Gateway (in first public subnet)
    const natGateway = new aws.ec2.NatGateway("genesis3d-nat-gateway", {
        allocationId: eip.id,
        subnetId: publicSubnets[0].id,
        tags: {
            ...tags,
            Name: "genesis3d-nat-gateway",
        },
    }, { dependsOn: [internetGateway] });

    // Public Route Table
    const publicRouteTable = new aws.ec2.RouteTable("genesis3d-public-rt", {
        vpcId: vpc.id,
        routes: [
            {
                cidrBlock: "0.0.0.0/0",
                gatewayId: internetGateway.id,
            },
        ],
        tags: {
            ...tags,
            Name: "genesis3d-public-rt",
        },
    });

    // Private Route Table
    const privateRouteTable = new aws.ec2.RouteTable("genesis3d-private-rt", {
        vpcId: vpc.id,
        routes: [
            {
                cidrBlock: "0.0.0.0/0",
                natGatewayId: natGateway.id,
            },
        ],
        tags: {
            ...tags,
            Name: "genesis3d-private-rt",
        },
    });

    // Database Route Table (no internet access)
    const dbRouteTable = new aws.ec2.RouteTable("genesis3d-db-rt", {
        vpcId: vpc.id,
        tags: {
            ...tags,
            Name: "genesis3d-db-rt",
        },
    });

    // Associate public subnets with public route table
    publicSubnets.forEach((subnet, index) => {
        new aws.ec2.RouteTableAssociation(`genesis3d-public-rta-${index + 1}`, {
            subnetId: subnet.id,
            routeTableId: publicRouteTable.id,
        });
    });

    // Associate private subnets with private route table
    privateSubnets.forEach((subnet, index) => {
        new aws.ec2.RouteTableAssociation(`genesis3d-private-rta-${index + 1}`, {
            subnetId: subnet.id,
            routeTableId: privateRouteTable.id,
        });
    });

    // Associate database subnets with database route table
    dbSubnets.forEach((subnet, index) => {
        new aws.ec2.RouteTableAssociation(`genesis3d-db-rta-${index + 1}`, {
            subnetId: subnet.id,
            routeTableId: dbRouteTable.id,
        });
    });

    return {
        vpc,
        internetGateway,
        natGateway,
        publicSubnets,
        privateSubnets,
        dbSubnets,
        publicRouteTable,
        privateRouteTable,
        dbRouteTable,
        eip,
    };
}