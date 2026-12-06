'use strict';
// All configuration comes from environment variables. No secrets are hard-coded.
// On AWS, /etc/taskboard.env is written by the EC2 UserData script (see infra/template.yaml).
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const env = process.env;

const config = {
  port: parseInt(env.PORT || '3000', 10),
  region: env.AWS_REGION || 'us-east-1',
  db: {
    host: env.DB_HOST || '127.0.0.1',
    port: parseInt(env.DB_PORT || '3306', 10),
    name: env.DB_NAME || 'taskboard',
    user: env.DB_USER || 'taskboard',
    password: env.DB_PASSWORD || '',
    secretArn: env.DB_SECRET_ARN || '',
  },
  apiKey: env.API_KEY || '',
  apiKeySecretArn: env.API_KEY_SECRET_ARN || '',
  s3Bucket: env.S3_BUCKET || '',
  maxUploadBytes: parseInt(env.MAX_UPLOAD_BYTES || String(5 * 1024 * 1024), 10),
};

// Resolve secrets from AWS Secrets Manager when ARNs are provided (production).
// Locally you can set DB_PASSWORD / API_KEY directly in a .env file instead.
async function loadSecrets() {
  if (!config.db.secretArn && !config.apiKeySecretArn) return config;
  const sm = new SecretsManagerClient({ region: config.region });
  if (config.db.secretArn) {
    const out = await sm.send(new GetSecretValueCommand({ SecretId: config.db.secretArn }));
    const s = JSON.parse(out.SecretString);
    config.db.user = s.username;
    config.db.password = s.password;
  }
  if (config.apiKeySecretArn) {
    const out = await sm.send(new GetSecretValueCommand({ SecretId: config.apiKeySecretArn }));
    const s = JSON.parse(out.SecretString);
    config.apiKey = s.apiKey;
  }
  return config;
}

module.exports = { config, loadSecrets };
