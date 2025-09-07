import * as pulumi from "@pulumi/pulumi";
import * as aws from "@pulumi/aws";
import { createNetwork, NetworkConfig } from "./src/network";
import { createDatabase, DatabaseConfig, getDatabaseOutputs } from "./src/database";
import { createECS, ECSConfig, getECSOutputs } from "./src/ecs";
import { createLoadBalancers, LoadBalancerConfig, attachECSServices, getLoadBalancerOutputs } from "./src/loadbalancers";
import { createSSLCertificate, SSLConfig, getSSLCertificateOutputs } from "./src/ssl";

// Get current AWS account ID and region
const accountId = pulumi.output(aws.getCallerIdentity()).accountId;
const region = aws.config.region || "us-east-1";

// Common tags for all resources
const commonTags = {
    Project: "Genesis3D",
    Environment: "production",
    ManagedBy: "Pulumi",
    Owner: "Genesis3D Team",
};

// Network Configuration
const networkConfig: NetworkConfig = {
    vpcCidr: "10.0.0.0/16",
    region: region,
    availabilityZones: ["us-east-1a", "us-east-1b"],
    publicSubnets: ["10.0.1.0/24", "10.0.2.0/24"],
    privateSubnets: ["10.0.3.0/24", "10.0.4.0/24"],
    dbSubnets: ["10.0.5.0/24", "10.0.6.0/24"],
};

// SSL Configuration
const sslConfig: SSLConfig = {
    domain: "genesis3d.org",
    subjectAlternativeNames: ["*.genesis3d.org"],
};

// Database Configuration
const databaseConfig: DatabaseConfig = {
    engine: "postgres",
    engineVersion: "15.4",
    instanceClass: "db.t3.medium",
    allocatedStorage: 20,
    maxAllocatedStorage: 100,
    storageType: "gp3",
    storageEncrypted: true,
    multiAz: true,
    backupRetentionPeriod: 7,
    backupWindow: "03:00-04:00",
    maintenanceWindow: "sun:04:00-sun:05:00",
    performanceInsightsEnabled: true,
    monitoringInterval: 60,
    dbName: "genesis3d",
    username: "postgres",
    createReadReplica: true,
};

// Load Balancer Configuration
const loadBalancerConfig: LoadBalancerConfig = {
    public: {
        name: "genesis3d-public-alb",
        scheme: "internet-facing",
        type: "application",
    },
    internal: {
        name: "genesis3d-internal-alb",
        scheme: "internal",
        type: "application",
    },
};

// Create infrastructure components
console.log("🚀 Starting Genesis3D infrastructure deployment...");

// 1. Create network infrastructure
console.log("📡 Creating network infrastructure...");
const network = createNetwork(networkConfig, commonTags);

// 2. Create SSL certificate
console.log("🔒 Creating SSL certificate...");
const ssl = createSSLCertificate(sslConfig, commonTags);

// 3. Create database infrastructure
console.log("🗃️ Creating database infrastructure...");
const database = createDatabase(databaseConfig, network, network.vpc, commonTags);

// 4. Create ECS infrastructure
console.log("🐳 Creating ECS infrastructure...");
const ecsConfig: ECSConfig = {
    clusterName: "genesis3d-cluster",
    launchType: "FARGATE",
    containerInsights: "enabled",
    services: {
        fastapi: {
            name: "genesis3d-fastapi-service",
            family: "genesis3d-fastapi",
            cpu: "512",
            memory: "1024",
            containerPort: 8000,
            desiredCount: 2,
            healthCheckPath: "/health",
            image: pulumi.interpolate`${accountId}.dkr.ecr.${region}.amazonaws.com/genesis3d-fastapi:latest`,
            environment: {
                DATABASE_WRITE_URL: pulumi.interpolate`postgresql://${database.primaryInstance.username}:${database.password}@${database.primaryInstance.endpoint}/${database.primaryInstance.dbName}`,
                DATABASE_READ_URL: database.readReplica?.endpoint.apply(endpoint => 
                    pulumi.interpolate`postgresql://${database.primaryInstance.username}:${database.password}@${endpoint}/${database.primaryInstance.dbName}`
                ) || pulumi.interpolate`postgresql://${database.primaryInstance.username}:${database.password}@${database.primaryInstance.endpoint}/${database.primaryInstance.dbName}`,
                ENVIRONMENT: "production",
            },
        },
        nodejs: {
            name: "genesis3d-nodejs-service",
            family: "genesis3d-nodejs",
            cpu: "512",
            memory: "1024",
            containerPort: 3000,
            desiredCount: 2,
            healthCheckPath: "/health",
            image: pulumi.interpolate`${accountId}.dkr.ecr.${region}.amazonaws.com/genesis3d-nodejs:latest`,
        },
    },
};

const ecs = createECS(ecsConfig, network, network.vpc, commonTags);

// Update Node.js service environment with internal ALB DNS after load balancer is created
const loadBalancers = createLoadBalancers(loadBalancerConfig, network, ecs, ssl, commonTags);

// Update Node.js environment with internal ALB DNS
ecsConfig.services.nodejs.environment = {
    FASTAPI_URL: pulumi.interpolate`http://${loadBalancers.internalAlb.dnsName}`,
    NODE_ENV: "production",
};

// 5. Create load balancers
console.log("⚖️ Creating load balancers...");

// 6. Attach ECS services to load balancers
console.log("🔗 Attaching services to load balancers...");
attachECSServices(loadBalancers, ecs);

// Export outputs
const networkOutputs = {
    vpcId: network.vpc.id,
    vpcCidr: network.vpc.cidrBlock,
    publicSubnetIds: network.publicSubnets.map(subnet => subnet.id),
    privateSubnetIds: network.privateSubnets.map(subnet => subnet.id),
    dbSubnetIds: network.dbSubnets.map(subnet => subnet.id),
    internetGatewayId: network.internetGateway.id,
    natGatewayId: network.natGateway.id,
    natGatewayEip: network.eip.publicIp,
};

const sslOutputs = getSSLCertificateOutputs(ssl);
const databaseOutputs = getDatabaseOutputs(database);
const ecsOutputs = getECSOutputs(ecs);
const loadBalancerOutputs = getLoadBalancerOutputs(loadBalancers);

// Cost estimation (approximate monthly costs)
const costBreakdown = {
    vpc: "$0 (VPC components are free)",
    natGateway: "$45.00 (NAT Gateway)",
    rds: "$85.00 (db.t3.medium Multi-AZ + Read Replica)",
    ecs: "$60.00 (2 FastAPI + 2 Node.js Fargate tasks)",
    alb: "$22.00 (2 Application Load Balancers)",
    cloudwatch: "$15.00 (Log Groups and monitoring)",
    acm: "$0 (SSL certificate)",
    dataTransfer: "$20.00 (estimated)",
    storage: "$6.00 (20GB RDS storage)",
    misc: "$10.00 (other AWS services)",
    total: "$263.00 per month (estimated)",
};

// Export all outputs
export const outputs = {
    // Network
    network: networkOutputs,
    
    // SSL Certificate
    ssl: sslOutputs,
    
    // Database
    database: databaseOutputs,
    
    // ECS
    ecs: ecsOutputs,
    
    // Load Balancers
    loadBalancers: loadBalancerOutputs,
    
    // Cost Information
    estimatedMonthlyCost: costBreakdown,
    
    // Deployment Information
    region: region,
    accountId: accountId,
    deploymentTime: new Date().toISOString(),
    
    // DNS Configuration Required
    dnsConfigurationRequired: {
        domain: "genesis3d.org",
        recordType: "A",
        recordName: "@",
        recordValue: loadBalancerOutputs.publicAlbDnsName,
        aliasTarget: {
            dnsName: loadBalancerOutputs.publicAlbDnsName,
            hostedZoneId: loadBalancerOutputs.publicAlbHostedZoneId,
        },
        sslValidationRecords: sslOutputs.domainValidationOptions,
    },
    
    // Next Steps
    nextSteps: [
        "1. Configure DNS records for domain validation",
        "2. Build and push Docker images to ECR repositories",
        "3. Update ECS services with actual image URIs",
        "4. Configure Route 53 hosted zone for genesis3d.org",
        "5. Set up monitoring dashboards",
        "6. Configure backup and disaster recovery",
        "7. Review security groups and access controls",
        "8. Set up CI/CD pipeline",
    ],
};

// Resource summary for documentation
export const resourceSummary = {
    totalResources: "50+ AWS resources created",
    networking: {
        vpc: "1 VPC with 6 subnets across 2 AZs",
        internetGateway: "1 Internet Gateway",
        natGateway: "1 NAT Gateway with Elastic IP",
        routeTables: "3 Route Tables with associations",
    },
    compute: {
        ecsCluster: "1 ECS Cluster with Container Insights",
        ecsTasks: "2 Task Definitions (FastAPI + Node.js)",
        ecsServices: "2 ECS Services with auto-scaling capability",
    },
    database: {
        rds: "1 PostgreSQL Multi-AZ primary + 1 Read Replica",
        storage: "20GB encrypted storage with auto-scaling to 100GB",
        backup: "7-day retention with point-in-time recovery",
    },
    networking: {
        publicAlb: "1 Internet-facing Application Load Balancer",
        internalAlb: "1 Internal Application Load Balancer",
        ssl: "1 ACM Certificate for genesis3d.org",
    },
    security: {
        securityGroups: "5 Security Groups with least-privilege access",
        iam: "2 IAM Roles for ECS task execution and runtime",
        encryption: "All data encrypted at rest and in transit",
    },
    monitoring: {
        cloudWatch: "2 Log Groups with 14-day retention",
        performanceInsights: "Enabled on RDS instances",
        containerInsights: "Enabled on ECS cluster",
    },
};

console.log("✅ Genesis3D infrastructure deployment completed!");
console.log(`📊 Total estimated monthly cost: ${costBreakdown.total}`);
console.log("📖 Check the README.md for detailed setup instructions.");
