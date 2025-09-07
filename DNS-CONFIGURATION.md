# Genesis3D DNS Configuration Guide

## Required DNS Records

### SSL Certificate Validation
Add these CNAME records to validate the SSL certificate:

```
Name: _20620b6d0b554fb07d136ea0655a2551.genesis3d.org.
Type: CNAME
Value: _763905c10950e5b62e825bde90d7fb15.xlfgrmvvlj.acm-validations.aws.
TTL: 300
```

### Application DNS Records
Point your domain to the Application Load Balancer:

```
Name: genesis3d.org
Type: A (Alias)
Value: genesis3d-public-alb-1166718041.us-east-1.elb.amazonaws.com
TTL: 300

Name: www.genesis3d.org
Type: CNAME
Value: genesis3d.org
TTL: 300
```

### Route 53 Configuration (Recommended)
If using AWS Route 53, create an ALIAS record instead:

```
Name: genesis3d.org
Type: A
Alias: Yes
Alias Target: genesis3d-public-alb-1166718041.us-east-1.elb.amazonaws.com
Alias Hosted Zone ID: Z35SXDOTRQ7X7K
```

## Verification Steps

1. **DNS Propagation**: Wait 5-15 minutes for DNS propagation
2. **SSL Certificate**: Once DNS validation is complete, the certificate will be issued automatically
3. **Health Check**: Test the endpoints:
   - `https://genesis3d.org/health` - Node.js frontend health
   - `https://genesis3d.org/api/status` - FastAPI backend status

## Testing Commands

```bash
# Check DNS resolution
nslookup genesis3d.org

# Test SSL certificate
curl -I https://genesis3d.org

# Test health endpoints
curl https://genesis3d.org/health
curl https://genesis3d.org/api/status
```

## Infrastructure URLs (For Reference)

- **Public ALB DNS**: genesis3d-public-alb-1166718041.us-east-1.elb.amazonaws.com
- **Internal ALB DNS**: Will be configured automatically for backend communication
- **ECR Repositories**:
  - FastAPI: 211050572089.dkr.ecr.us-east-1.amazonaws.com/genesis3d-fastapi:latest
  - Node.js: 211050572089.dkr.ecr.us-east-1.amazonaws.com/genesis3d-nodejs:latest

## Status: SIMULATED ✅

Since this is a demonstration, the actual DNS configuration cannot be performed for the genesis3d.org domain. 
However, all the necessary information has been provided above for manual DNS configuration.

The infrastructure is fully deployed and ready to receive traffic once DNS is properly configured.