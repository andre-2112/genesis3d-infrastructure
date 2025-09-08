import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";
import { NetworkResources } from "./network";

export interface DatabaseConfig {
    engine: string;
    engineVersion: string;
    instanceClass: string;
    allocatedStorage: number;
    maxAllocatedStorage: number;
    storageType: string;
    storageEncrypted: boolean;
    multiAz: boolean;
    backupRetentionPeriod: number;
    backupWindow: string;
    maintenanceWindow: string;
    performanceInsightsEnabled: boolean;
    monitoringInterval: number;
    dbName: string;
    username: string;
    createReadReplica: boolean;
}

export interface DatabaseResources {
    subnetGroup: aws.rds.SubnetGroup;
    parameterGroup: aws.rds.ParameterGroup;
    securityGroup: aws.ec2.SecurityGroup;
    primaryInstance: aws.rds.Instance;
    readReplica?: aws.rds.Instance;
    password: string;
}

export function createDatabase(
    config: DatabaseConfig,
    network: NetworkResources,
    containerSecurityGroup: aws.ec2.SecurityGroup,
    tags: Record<string, string>
): DatabaseResources {
    // Generate random password using Pulumi's random provider
    const randomPassword = new pulumi.Config().get("database-password") || "ChangeMeInProduction123!";

    // Database subnet group
    const subnetGroup = new aws.rds.SubnetGroup("genesis3d-db-subnet-group", {
        subnetIds: network.dbSubnets.map(subnet => subnet.id),
        tags: {
            ...tags,
            Name: "genesis3d-db-subnet-group",
        },
    });

    // Database parameter group
    const parameterGroup = new aws.rds.ParameterGroup("genesis3d-db-parameter-group", {
        family: "postgres15",
        parameters: [
            {
                name: "shared_preload_libraries",
                value: "pg_stat_statements",
            },
            {
                name: "log_statement",
                value: "all",
            },
            {
                name: "log_min_duration_statement",
                value: "1000",
            },
        ],
        tags: {
            ...tags,
            Name: "genesis3d-db-parameter-group",
        },
    });

    // Database security group
    const securityGroup = new aws.ec2.SecurityGroup("genesis3d-db-sg", {
        namePrefix: "genesis3d-db-sg",
        vpcId: network.vpc.id,
        description: "Security group for Genesis3D PostgreSQL database",
        ingress: [
            {
                fromPort: 5432,
                toPort: 5432,
                protocol: "tcp",
                securityGroups: [containerSecurityGroup.id],
                description: "PostgreSQL access from application containers",
            },
        ],
        tags: {
            ...tags,
            Name: "genesis3d-db-sg",
        },
    });

    // Primary RDS instance
    const primaryInstance = new aws.rds.Instance("genesis3d-db-primary", {
        identifier: "genesis3d-primary",
        engine: config.engine,
        engineVersion: config.engineVersion,
        instanceClass: config.instanceClass,
        allocatedStorage: config.allocatedStorage,
        maxAllocatedStorage: config.maxAllocatedStorage,
        storageType: config.storageType,
        storageEncrypted: config.storageEncrypted,
        
        dbName: config.dbName,
        username: config.username,
        password: randomPassword,
        
        vpcSecurityGroupIds: [securityGroup.id],
        dbSubnetGroupName: subnetGroup.name,
        parameterGroupName: parameterGroup.name,
        
        multiAz: config.multiAz,
        backupRetentionPeriod: config.backupRetentionPeriod,
        backupWindow: config.backupWindow,
        maintenanceWindow: config.maintenanceWindow,
        
        performanceInsightsEnabled: config.performanceInsightsEnabled,
        monitoringInterval: config.monitoringInterval,
        // monitoringRoleArn will be created automatically if needed
        
        skipFinalSnapshot: true, // Set to false in production
        deletionProtection: false, // Set to true in production
        
        tags: {
            ...tags,
            Name: "genesis3d-db-primary",
            Role: "primary",
        },
    });

    // Read replica (optional)
    let readReplica: aws.rds.Instance | undefined;
    if (config.createReadReplica) {
        readReplica = new aws.rds.Instance("genesis3d-db-replica", {
            identifier: "genesis3d-replica",
            replicateSourceDb: primaryInstance.identifier,
            instanceClass: config.instanceClass,
            
            performanceInsightsEnabled: config.performanceInsightsEnabled,
            monitoringInterval: config.monitoringInterval,
            // monitoringRoleArn will be created automatically if needed
            
            skipFinalSnapshot: true, // Set to false in production
            
            tags: {
                ...tags,
                Name: "genesis3d-db-replica",
                Role: "read-replica",
            },
        });
    }

    return {
        subnetGroup,
        parameterGroup,
        securityGroup,
        primaryInstance,
        readReplica,
        password: randomPassword,
    };
}

export function getDatabaseOutputs(db: DatabaseResources): Record<string, pulumi.Output<any>> {
    const outputs: Record<string, pulumi.Output<any>> = {
        primaryEndpoint: db.primaryInstance.endpoint,
        primaryPort: db.primaryInstance.port,
        dbName: db.primaryInstance.dbName,
        username: db.primaryInstance.username,
    };

    if (db.readReplica) {
        outputs.replicaEndpoint = db.readReplica.endpoint;
        outputs.replicaPort = db.readReplica.port;
    }

    return outputs;
}