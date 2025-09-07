# Genesis3D Infrastructure

Complete AWS infrastructure for Genesis3D 3-tier web application using Pulumi TypeScript. This infrastructure supports the domain `genesis3d.org` and consists of a Node.js frontend, FastAPI backend, and PostgreSQL database with read replicas.

## 🏗️ Architecture Overview

```
Internet → Public ALB (HTTPS) → Node.js Containers (Public Subnet)
                                      ↓
                                 Internal ALB (HTTP) → FastAPI Containers (Private Subnet)
                                                              ↓
                                                        RDS PostgreSQL Multi-AZ + Read Replica (DB Subnets)
```

### Infrastructure Components

- **VPC**: `10.0.0.0/16` spanning 2 availability zones (`us-east-1a`, `us-east-1b`)
- **Subnets**: 
  - Public: `10.0.1.0/24`, `10.0.2.0/24`
  - Private: `10.0.3.0/24`, `10.0.4.0/24` 
  - Database: `10.0.5.0/24`, `10.0.6.0/24`
- **Compute**: ECS Fargate cluster with FastAPI and Node.js services
- **Database**: PostgreSQL 15.4 Multi-AZ with read replica
- **Load Balancing**: Public and internal Application Load Balancers
- **Security**: SSL certificate for `genesis3d.org` with comprehensive security groups

## 📋 Prerequisites

Before deploying this infrastructure, ensure you have:

1. **AWS CLI** configured with appropriate credentials
   ```bash
   aws configure
   aws sts get-caller-identity  # Verify your identity
   ```

2. **Pulumi CLI** installed and configured
   ```bash
   # Install Pulumi
   curl -fsSL https://get.pulumi.com | sh
   
   # Login to Pulumi (can use local backend)
   pulumi login
   ```

3. **Node.js and npm** (version 18 or later)
   ```bash
   node --version  # Should be v18+
   npm --version
   ```

4. **Domain ownership** for `genesis3d.org` (for SSL certificate validation)

## 🚀 Quick Start

### 1. Clone and Setup

```bash
git clone https://github.com/andre-2112/genesis3d-infrastructure.git
cd genesis3d-infrastructure
npm install
```

### 2. Configure Pulumi Stack

```bash
# Create a new stack (or use existing)
pulumi stack init dev  # or prod

# Set AWS region
pulumi config set aws:region us-east-1

# Optional: Set custom domain if different from genesis3d.org
pulumi config set domain your-domain.com
```

### 3. Deploy Infrastructure

```bash
# Preview changes
pulumi preview

# Deploy (takes ~15-20 minutes)
pulumi up

# View outputs
pulumi stack output
```

### 4. Post-Deployment Steps

1. **SSL Certificate Validation**:
   - Check the outputs for DNS validation records
   - Add the validation records to your domain's DNS
   - Wait for validation to complete (can take up to 30 minutes)

2. **Build and Push Docker Images**:
   ```bash
   # Get ECR login command from outputs
   aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account-id>.dkr.ecr.us-east-1.amazonaws.com
   
   # Build and push your application images
   docker build -t genesis3d-fastapi ./path/to/fastapi
   docker tag genesis3d-fastapi:latest <account-id>.dkr.ecr.us-east-1.amazonaws.com/genesis3d-fastapi:latest
   docker push <account-id>.dkr.ecr.us-east-1.amazonaws.com/genesis3d-fastapi:latest
   
   # Similar for Node.js image
   ```

3. **DNS Configuration**:
   - Point your domain to the public ALB DNS name
   - Or set up Route 53 hosted zone for better integration

## 📊 Cost Breakdown

| Service | Monthly Cost | Description |
|---------|-------------|-------------|
| NAT Gateway | $45.00 | NAT Gateway for private subnet internet access |
| RDS (Multi-AZ + Replica) | $85.00 | db.t3.medium instances with storage |
| ECS Fargate | $60.00 | 4 Fargate tasks (2 FastAPI + 2 Node.js) |
| Application Load Balancers | $22.00 | 2 ALBs (public + internal) |
| CloudWatch | $15.00 | Log groups and monitoring |
| Data Transfer | $20.00 | Estimated data transfer costs |
| Storage | $6.00 | 20GB RDS storage |
| Other | $10.00 | VPC endpoints, misc services |
| **Total** | **~$263.00/month** | **Estimated monthly cost** |

### Cost Optimization Tips

- Use Reserved Instances for predictable workloads (up to 40% savings)
- Consider Spot Fargate for non-critical services (up to 70% savings)
- Implement auto-scaling to optimize resource usage
- Use CloudWatch to monitor and rightsize instances
- Consider single-AZ for development environments

## 🔧 Configuration

### Environment Variables

The infrastructure automatically configures these environment variables:

**FastAPI Containers**:
```
DATABASE_WRITE_URL=postgresql://postgres:PASSWORD@PRIMARY_ENDPOINT:5432/genesis3d
DATABASE_READ_URL=postgresql://postgres:PASSWORD@REPLICA_ENDPOINT:5432/genesis3d
ENVIRONMENT=production
```

**Node.js Containers**:
```
FASTAPI_URL=http://INTERNAL_ALB_DNS
NODE_ENV=production
```

### Customization

You can customize the infrastructure by modifying the configuration objects in `index.ts`:

```typescript
// Network Configuration
const networkConfig: NetworkConfig = {
    vpcCidr: "10.0.0.0/16",  // Change VPC CIDR
    availabilityZones: ["us-east-1a", "us-east-1b"],  // Add more AZs
    // ... other network settings
};

// Database Configuration  
const databaseConfig: DatabaseConfig = {
    instanceClass: "db.t3.large",  // Upgrade instance size
    allocatedStorage: 100,  // Increase storage
    // ... other database settings
};
```

## 🔒 Security

### Security Groups

- **Public ALB SG**: Allows HTTP (80) and HTTPS (443) from internet
- **Private Container SG**: Allows traffic from ALBs only  
- **Internal ALB SG**: Allows HTTP (80) from Node.js containers
- **Database SG**: Allows PostgreSQL (5432) from application containers only

### IAM Roles

- **ECS Task Execution Role**: Minimal permissions for container execution
- **ECS Task Role**: Runtime permissions for application containers
- **RDS Monitoring Role**: CloudWatch monitoring for database

### Encryption

- All RDS data encrypted at rest using AWS KMS
- SSL/TLS encryption for all data in transit
- Secrets Manager for database passwords

## 📊 Monitoring

### CloudWatch

- **Log Groups**: Separate log groups for each service with 14-day retention
- **Container Insights**: Enabled on ECS cluster for detailed metrics
- **Performance Insights**: Enabled on RDS instances

### Key Metrics to Monitor

- ECS service CPU and memory utilization
- ALB target health and response times
- RDS CPU, connections, and query performance
- NAT Gateway data transfer costs

## 🔄 CI/CD Integration

### GitHub Actions Example

```yaml
name: Deploy Infrastructure
on:
  push:
    branches: [main]
    
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'
      - name: Install dependencies
        run: npm install
      - name: Deploy with Pulumi
        run: |
          pulumi stack select prod
          pulumi up --yes
        env:
          PULUMI_ACCESS_TOKEN: ${{ secrets.PULUMI_ACCESS_TOKEN }}
          AWS_ACCESS_KEY_ID: ${{ secrets.AWS_ACCESS_KEY_ID }}
          AWS_SECRET_ACCESS_KEY: ${{ secrets.AWS_SECRET_ACCESS_KEY }}
```

## 🐛 Troubleshooting

### Common Issues

1. **SSL Certificate Validation Stuck**
   - Ensure DNS validation records are correctly added
   - Check domain registrar's DNS propagation (can take 24-48 hours)
   - Use `dig` or `nslookup` to verify DNS records

2. **ECS Tasks Failing Health Checks**
   - Verify your application has `/health` endpoint
   - Check CloudWatch logs for container startup errors
   - Ensure security groups allow ALB health check traffic

3. **Database Connection Issues**
   - Verify security groups allow traffic on port 5432
   - Check if containers are in correct subnets
   - Verify environment variables contain correct connection strings

4. **High NAT Gateway Costs**
   - Monitor data transfer usage in CloudWatch
   - Consider VPC endpoints for AWS service traffic
   - Optimize application to reduce external API calls

### Useful Commands

```bash
# Check deployment status
pulumi stack output

# View resource details
pulumi stack graph

# Force refresh state
pulumi refresh

# View detailed logs
pulumi logs

# Destroy infrastructure (⚠️ irreversible)
pulumi destroy
```

## 🔧 Maintenance

### Regular Tasks

1. **Security Updates**: Regularly update base Docker images and Pulumi packages
2. **Cost Review**: Monthly review of AWS billing and resource utilization  
3. **Backup Verification**: Test RDS automated backups and point-in-time recovery
4. **Performance Tuning**: Review CloudWatch metrics and optimize resource allocation

### Scaling

To scale the application:

1. **Horizontal Scaling**: Increase `desiredCount` in ECS service configuration
2. **Vertical Scaling**: Increase `cpu` and `memory` in task definitions
3. **Database Scaling**: Upgrade RDS instance class or add more read replicas

## 📚 Additional Resources

- [Pulumi AWS Documentation](https://www.pulumi.com/docs/clouds/aws/)
- [AWS Well-Architected Framework](https://aws.amazon.com/architecture/well-architected/)
- [ECS Best Practices](https://docs.aws.amazon.com/AmazonECS/latest/bestpracticesguide/)
- [RDS Best Practices](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_BestPractices.html)

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙋 Support

For questions or support:
- Create an [issue](https://github.com/andre-2112/genesis3d-infrastructure/issues)
- Check existing documentation and troubleshooting guide
- Review AWS and Pulumi documentation

---

**⚡ Generated with [Claude Code](https://claude.ai/code)**

*This infrastructure was designed to be production-ready with security, scalability, and cost-effectiveness in mind.*