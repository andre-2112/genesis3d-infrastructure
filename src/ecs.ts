import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";
import { NetworkResources } from "./network";

export interface ContainerConfig {
    name: string;
    family: string;
    cpu: string;
    memory: string;
    containerPort: number;
    desiredCount: number;
    healthCheckPath: string;
    image: string;
    environment?: Record<string, string>;
}

export interface ECSConfig {
    clusterName: string;
    launchType: string;
    containerInsights: string;
    services: {
        fastapi: ContainerConfig;
        nodejs: ContainerConfig;
    };
}

export interface ECSResources {
    cluster: aws.ecs.Cluster;
    fastapiTaskDefinition: aws.ecs.TaskDefinition;
    nodejsTaskDefinition: aws.ecs.TaskDefinition;
    fastapiService: aws.ecs.Service;
    nodejsService: aws.ecs.Service;
    fastapiSecurityGroup: aws.ec2.SecurityGroup;
    nodejsSecurityGroup: aws.ec2.SecurityGroup;
    taskExecutionRole: aws.iam.Role;
    taskRole: aws.iam.Role;
    logGroups: {
        fastapi: aws.cloudwatch.LogGroup;
        nodejs: aws.cloudwatch.LogGroup;
    };
}

export function createECS(
    config: ECSConfig,
    network: NetworkResources,
    publicAlbSecurityGroup: aws.ec2.SecurityGroup,
    tags: Record<string, string>,
    publicTargetGroup?: aws.lb.TargetGroup,
    internalTargetGroup?: aws.lb.TargetGroup,
    internalAlbSecurityGroup?: aws.ec2.SecurityGroup,
    existingSecurityGroups?: { nodejsSecurityGroup: aws.ec2.SecurityGroup },
    internalAlbDnsName?: pulumi.Output<string>
): ECSResources {
    // ECS Cluster
    const cluster = new aws.ecs.Cluster("genesis3d-cluster", {
        name: config.clusterName,
        settings: [
            {
                name: "containerInsights",
                value: config.containerInsights,
            },
        ],
        tags: {
            ...tags,
            Name: config.clusterName,
        },
    });

    // IAM Role for Task Execution
    const taskExecutionRole = new aws.iam.Role("genesis3d-task-execution-role", {
        assumeRolePolicy: JSON.stringify({
            Version: "2012-10-17",
            Statement: [
                {
                    Action: "sts:AssumeRole",
                    Effect: "Allow",
                    Principal: {
                        Service: "ecs-tasks.amazonaws.com",
                    },
                },
            ],
        }),
        tags: {
            ...tags,
            Name: "genesis3d-task-execution-role",
        },
    });

    // Attach the ECS task execution policy
    new aws.iam.RolePolicyAttachment("genesis3d-task-execution-policy", {
        role: taskExecutionRole.name,
        policyArn: "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy",
    });

    // IAM Role for Tasks
    const taskRole = new aws.iam.Role("genesis3d-task-role", {
        assumeRolePolicy: JSON.stringify({
            Version: "2012-10-17",
            Statement: [
                {
                    Action: "sts:AssumeRole",
                    Effect: "Allow",
                    Principal: {
                        Service: "ecs-tasks.amazonaws.com",
                    },
                },
            ],
        }),
        tags: {
            ...tags,
            Name: "genesis3d-task-role",
        },
    });

    // CloudWatch Log Groups
    const fastapiLogGroup = new aws.cloudwatch.LogGroup("genesis3d-fastapi-logs", {
        name: "/ecs/genesis3d-fastapi",
        retentionInDays: 14,
        tags: {
            ...tags,
            Name: "genesis3d-fastapi-logs",
        },
    });

    const nodejsLogGroup = new aws.cloudwatch.LogGroup("genesis3d-nodejs-logs", {
        name: "/ecs/genesis3d-nodejs",
        retentionInDays: 14,
        tags: {
            ...tags,
            Name: "genesis3d-nodejs-logs",
        },
    });

    // Security Groups
    const fastapiSecurityGroup = new aws.ec2.SecurityGroup("genesis3d-fastapi-sg", {
        namePrefix: "genesis3d-fastapi-sg",
        vpcId: network.vpc.id,
        description: "Security group for Genesis3D FastAPI containers",
        ingress: [
            {
                fromPort: config.services.fastapi.containerPort,
                toPort: config.services.fastapi.containerPort,
                protocol: "tcp",
                securityGroups: internalAlbSecurityGroup ? [internalAlbSecurityGroup.id] : [],
                description: "HTTP access from internal ALB",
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
            Name: "genesis3d-fastapi-sg",
        },
    });

    const nodejsSecurityGroup = existingSecurityGroups?.nodejsSecurityGroup || new aws.ec2.SecurityGroup("genesis3d-nodejs-sg", {
        namePrefix: "genesis3d-nodejs-sg",
        vpcId: network.vpc.id,
        description: "Security group for Genesis3D Node.js containers",
        ingress: [
            {
                fromPort: config.services.nodejs.containerPort,
                toPort: config.services.nodejs.containerPort,
                protocol: "tcp",
                securityGroups: [publicAlbSecurityGroup.id],
                description: "HTTP access from public ALB",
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
            Name: "genesis3d-nodejs-sg",
        },
    });

    // Allow Node.js to communicate with FastAPI
    new aws.ec2.SecurityGroupRule("nodejs-to-fastapi", {
        type: "ingress",
        fromPort: config.services.fastapi.containerPort,
        toPort: config.services.fastapi.containerPort,
        protocol: "tcp",
        sourceSecurityGroupId: nodejsSecurityGroup.id,
        securityGroupId: fastapiSecurityGroup.id,
        description: "FastAPI access from Node.js containers",
    });

    // FastAPI Task Definition
    const fastapiTaskDefinition = new aws.ecs.TaskDefinition("genesis3d-fastapi-task", {
        family: config.services.fastapi.family,
        networkMode: "awsvpc",
        requiresCompatibilities: ["FARGATE"],
        cpu: config.services.fastapi.cpu,
        memory: config.services.fastapi.memory,
        executionRoleArn: taskExecutionRole.arn,
        taskRoleArn: taskRole.arn,
        containerDefinitions: pulumi.jsonStringify([
            {
                name: config.services.fastapi.name,
                image: config.services.fastapi.image,
                portMappings: [
                    {
                        containerPort: config.services.fastapi.containerPort,
                        protocol: "tcp",
                    },
                ],
                environment: Object.entries(config.services.fastapi.environment || {}).map(([name, value]) => ({
                    name,
                    value,
                })),
                logConfiguration: {
                    logDriver: "awslogs",
                    options: {
                        "awslogs-group": fastapiLogGroup.name,
                        "awslogs-region": "us-east-1",
                        "awslogs-stream-prefix": "ecs",
                    },
                },
                healthCheck: {
                    command: ["CMD-SHELL", `curl -f http://localhost:${config.services.fastapi.containerPort}${config.services.fastapi.healthCheckPath} || exit 1`],
                    interval: 30,
                    timeout: 5,
                    retries: 3,
                    startPeriod: 60,
                },
            },
        ]),
        tags: {
            ...tags,
            Name: config.services.fastapi.family,
        },
    });

    // Node.js Task Definition
    const nodejsTaskDefinition = new aws.ecs.TaskDefinition("genesis3d-nodejs-task", {
        family: config.services.nodejs.family,
        networkMode: "awsvpc",
        requiresCompatibilities: ["FARGATE"],
        cpu: config.services.nodejs.cpu,
        memory: config.services.nodejs.memory,
        executionRoleArn: taskExecutionRole.arn,
        taskRoleArn: taskRole.arn,
        containerDefinitions: pulumi.jsonStringify([
            {
                name: config.services.nodejs.name,
                image: config.services.nodejs.image,
                portMappings: [
                    {
                        containerPort: config.services.nodejs.containerPort,
                        protocol: "tcp",
                    },
                ],
                environment: pulumi.all([internalAlbDnsName]).apply(([albDns]) => {
                    const env = config.services.nodejs.environment || {};
                    const envEntries = Object.entries(env).map(([name, value]) => ({ name, value }));
                    
                    // Add dynamic FASTAPI_URL if internal ALB DNS is available
                    if (albDns) {
                        envEntries.push({ name: "FASTAPI_URL", value: `http://${albDns}` });
                    }
                    
                    return envEntries;
                }),
                logConfiguration: {
                    logDriver: "awslogs",
                    options: {
                        "awslogs-group": nodejsLogGroup.name,
                        "awslogs-region": "us-east-1",
                        "awslogs-stream-prefix": "ecs",
                    },
                },
                healthCheck: {
                    command: ["CMD-SHELL", `curl -f http://localhost:${config.services.nodejs.containerPort}${config.services.nodejs.healthCheckPath} || exit 1`],
                    interval: 30,
                    timeout: 5,
                    retries: 3,
                    startPeriod: 60,
                },
            },
        ]),
        tags: {
            ...tags,
            Name: config.services.nodejs.family,
        },
    });

    // FastAPI ECS Service with Load Balancer
    const fastapiLoadBalancers = internalTargetGroup ? [
        {
            targetGroupArn: internalTargetGroup.arn,
            containerName: config.services.fastapi.name,
            containerPort: config.services.fastapi.containerPort,
        },
    ] : undefined;

    const fastapiService = new aws.ecs.Service("genesis3d-fastapi-service", {
        name: config.services.fastapi.name,
        cluster: cluster.id,
        taskDefinition: fastapiTaskDefinition.arn,
        launchType: config.launchType,
        desiredCount: config.services.fastapi.desiredCount,
        loadBalancers: fastapiLoadBalancers,
        networkConfiguration: {
            subnets: network.privateSubnets.map(subnet => subnet.id),
            securityGroups: [fastapiSecurityGroup.id],
            assignPublicIp: false,
        },
        tags: {
            ...tags,
            Name: config.services.fastapi.name,
        },
    });

    // Node.js ECS Service with Load Balancer
    const nodejsLoadBalancers = publicTargetGroup ? [
        {
            targetGroupArn: publicTargetGroup.arn,
            containerName: config.services.nodejs.name,
            containerPort: config.services.nodejs.containerPort,
        },
    ] : undefined;

    const nodejsService = new aws.ecs.Service("genesis3d-nodejs-service", {
        name: config.services.nodejs.name,
        cluster: cluster.id,
        taskDefinition: nodejsTaskDefinition.arn,
        launchType: config.launchType,
        desiredCount: config.services.nodejs.desiredCount,
        loadBalancers: nodejsLoadBalancers,
        networkConfiguration: {
            subnets: network.publicSubnets.map(subnet => subnet.id),
            securityGroups: [nodejsSecurityGroup.id],
            assignPublicIp: true,
        },
        tags: {
            ...tags,
            Name: config.services.nodejs.name,
        },
    });

    return {
        cluster,
        fastapiTaskDefinition,
        nodejsTaskDefinition,
        fastapiService,
        nodejsService,
        fastapiSecurityGroup,
        nodejsSecurityGroup,
        taskExecutionRole,
        taskRole,
        logGroups: {
            fastapi: fastapiLogGroup,
            nodejs: nodejsLogGroup,
        },
    };
}

export function getECSOutputs(ecs: ECSResources): Record<string, pulumi.Output<any>> {
    return {
        clusterName: ecs.cluster.name,
        fastapiServiceName: ecs.fastapiService.name,
        nodejsServiceName: ecs.nodejsService.name,
        taskExecutionRoleArn: ecs.taskExecutionRole.arn,
        taskRoleArn: ecs.taskRole.arn,
    };
}