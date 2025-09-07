import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

export interface SSLConfig {
    domain: string;
    subjectAlternativeNames: string[];
}

export interface SSLResources {
    certificate: aws.acm.Certificate;
    validation: aws.acm.CertificateValidation;
}

export function createSSLCertificate(config: SSLConfig, tags: Record<string, string>): SSLResources {
    // ACM Certificate for domain and wildcard subdomain
    const certificate = new aws.acm.Certificate("genesis3d-ssl-cert", {
        domainName: config.domain,
        subjectAlternativeNames: config.subjectAlternativeNames,
        validationMethod: "DNS",
        tags: {
            ...tags,
            Name: "genesis3d-ssl-cert",
        },
        lifecycle: {
            createBeforeDestroy: true,
        },
    });

    // Certificate validation (requires manual DNS validation)
    const validation = new aws.acm.CertificateValidation("genesis3d-cert-validation", {
        certificateArn: certificate.arn,
        validationRecordFqdns: certificate.domainValidationOptions.apply(options =>
            options.map(option => option.resourceRecordName)
        ),
        timeouts: {
            create: "10m",
        },
    });

    return {
        certificate,
        validation,
    };
}

export function getSSLCertificateOutputs(ssl: SSLResources): Record<string, pulumi.Output<any>> {
    return {
        certificateArn: ssl.certificate.arn,
        domainValidationOptions: ssl.certificate.domainValidationOptions,
        validationStatus: ssl.validation.id,
    };
}