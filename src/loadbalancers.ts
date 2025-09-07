import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";
import { NetworkResources } from "./network";
import { ECSResources } from "./ecs";
import { SSLResources } from "./ssl";

export interface LoadBalancerConfig {
    public: {
        name: string;
        scheme: string;
        type: string;
    };
    internal: {
        name: string;
        scheme: string;
        type: string;
    };
}

export interface LoadBalancerResources {
    publicAlb: aws.lb.LoadBalancer;
    internalAlb: aws.lb.LoadBalancer;
    publicAlbSecurityGroup: aws.ec2.SecurityGroup;
    internalAlbSecurityGroup: aws.ec2.SecurityGroup;
    publicTargetGroup: aws.lb.TargetGroup;
    internalTargetGroup: aws.lb.TargetGroup;
    publicHttpListener: aws.lb.Listener;
    publicHttpsListener: aws.lb.Listener;
    internalListener: aws.lb.Listener;
}

export function createLoadBalancers(
    config: LoadBalancerConfig,
    network: NetworkResources,
    ecs: ECSResources,
    ssl: SSLResources,
    tags: Record<string, string>
): LoadBalancerResources {
    // Public ALB Security Group
    const publicAlbSecurityGroup = new aws.ec2.SecurityGroup("genesis3d-public-alb-sg", {
        namePrefix: "genesis3d-public-alb-sg",
        vpcId: network.vpc.id,
        description: "Security group for public Application Load Balancer",
        ingress: [
            {
                fromPort: 80,
                toPort: 80,
                protocol: "tcp",
                cidrBlocks: ["0.0.0.0/0"],
                description: "HTTP access from internet",
            },
            {
                fromPort: 443,
                toPort: 443,
                protocol: "tcp",
                cidrBlocks: ["0.0.0.0/0"],
                description: "HTTPS access from internet",
            },
        ],
        egress: [
            {
                fromPort: 0,
                toPort: 0,
                protocol: "-1",
                cidrBlocks: ["0.0.0.0/0"],
                description: "All outbound traffic",
            },
        ],
        tags: {
            ...tags,
            Name: "genesis3d-public-alb-sg",
        },
    });

    // Internal ALB Security Group
    const internalAlbSecurityGroup = new aws.ec2.SecurityGroup("genesis3d-internal-alb-sg", {
        namePrefix: "genesis3d-internal-alb-sg",
        vpcId: network.vpc.id,
        description: "Security group for internal Application Load Balancer",
        ingress: [
            {
                fromPort: 80,
                toPort: 80,
                protocol: "tcp",
                securityGroups: [ecs.nodejsSecurityGroup.id],
                description: "HTTP access from Node.js containers",
            },
        ],
        egress: [
            {
                fromPort: 0,
                toPort: 0,
                protocol: "-1",
                cidrBlocks: ["0.0.0.0/0"],
                description: "All outbound traffic",
            },
        ],
        tags: {
            ...tags,
            Name: "genesis3d-internal-alb-sg",
        },
    });

    // Public Application Load Balancer
    const publicAlb = new aws.lb.LoadBalancer("genesis3d-public-alb", {
        name: config.public.name,
        loadBalancerType: config.public.type,
        scheme: config.public.scheme,
        subnets: network.publicSubnets.map(subnet => subnet.id),
        securityGroups: [publicAlbSecurityGroup.id],
        enableDeletionProtection: false, // Set to true in production
        tags: {
            ...tags,
            Name: config.public.name,
        },
    });

    // Internal Application Load Balancer
    const internalAlb = new aws.lb.LoadBalancer("genesis3d-internal-alb", {
        name: config.internal.name,
        loadBalancerType: config.internal.type,
        scheme: config.internal.scheme,
        subnets: network.privateSubnets.map(subnet => subnet.id),
        securityGroups: [internalAlbSecurityGroup.id],
        enableDeletionProtection: false, // Set to true in production
        tags: {
            ...tags,
            Name: config.internal.name,
        },
    });

    // Target Groups
    const publicTargetGroup = new aws.lb.TargetGroup("genesis3d-nodejs-tg", {
        name: "genesis3d-nodejs-tg",
        port: 3000,
        protocol: "HTTP",
        vpcId: network.vpc.id,
        targetType: "ip",
        healthCheck: {
            enabled: true,
            healthyThreshold: 2,
            unhealthyThreshold: 2,
            timeout: 5,
            interval: 30,
            path: "/health",
            matcher: "200",
            protocol: "HTTP",
            port: "traffic-port",
        },
        tags: {
            ...tags,
            Name: "genesis3d-nodejs-tg",
        },
    });

    const internalTargetGroup = new aws.lb.TargetGroup("genesis3d-fastapi-tg", {
        name: "genesis3d-fastapi-tg",
        port: 8000,
        protocol: "HTTP",
        vpcId: network.vpc.id,
        targetType: "ip",
        healthCheck: {
            enabled: true,
            healthyThreshold: 2,
            unhealthyThreshold: 2,
            timeout: 5,
            interval: 30,
            path: "/health",
            matcher: "200",
            protocol: "HTTP",
            port: "traffic-port",
        },
        tags: {
            ...tags,
            Name: "genesis3d-fastapi-tg",
        },
    });

    // Public ALB HTTP Listener (redirects to HTTPS)
    const publicHttpListener = new aws.lb.Listener("genesis3d-public-http-listener", {
        loadBalancerArn: publicAlb.arn,
        port: "80",
        protocol: "HTTP",
        defaultActions: [
            {
                type: "redirect",
                redirect: {
                    port: "443",
                    protocol: "HTTPS",
                    statusCode: "HTTP_301",
                },
            },
        ],
    });

    // Public ALB HTTPS Listener
    const publicHttpsListener = new aws.lb.Listener("genesis3d-public-https-listener", {
        loadBalancerArn: publicAlb.arn,
        port: "443",
        protocol: "HTTPS",
        certificateArn: ssl.certificate.arn,
        sslPolicy: "ELBSecurityPolicy-TLS-1-2-2017-01",
        defaultActions: [
            {
                type: "forward",
                targetGroupArn: publicTargetGroup.arn,
            },
        ],
    });

    // Internal ALB HTTP Listener
    const internalListener = new aws.lb.Listener("genesis3d-internal-listener", {
        loadBalancerArn: internalAlb.arn,
        port: "80",
        protocol: "HTTP",
        defaultActions: [
            {
                type: "forward",
                targetGroupArn: internalTargetGroup.arn,
            },
        ],
    });

    return {
        publicAlb,
        internalAlb,
        publicAlbSecurityGroup,
        internalAlbSecurityGroup,
        publicTargetGroup,
        internalTargetGroup,
        publicHttpListener,
        publicHttpsListener,
        internalListener,
    };
}

export function attachECSServices(
    loadBalancers: LoadBalancerResources,
    ecs: ECSResources
): void {
    // Attach FastAPI service to internal target group
    new aws.lb.TargetGroupAttachment("genesis3d-fastapi-attachment", {
        targetGroupArn: loadBalancers.internalTargetGroup.arn,
        targetId: ecs.fastapiService.id,
        port: 8000,
    });

    // Attach Node.js service to public target group
    new aws.lb.TargetGroupAttachment("genesis3d-nodejs-attachment", {
        targetGroupArn: loadBalancers.publicTargetGroup.arn,
        targetId: ecs.nodejsService.id,
        port: 3000,
    });
}

export function getLoadBalancerOutputs(loadBalancers: LoadBalancerResources): Record<string, pulumi.Output<any>> {
    return {
        publicAlbDnsName: loadBalancers.publicAlb.dnsName,
        publicAlbHostedZoneId: loadBalancers.publicAlb.zoneId,
        internalAlbDnsName: loadBalancers.internalAlb.dnsName,
        publicAlbArn: loadBalancers.publicAlb.arn,
        internalAlbArn: loadBalancers.internalAlb.arn,
    };
}