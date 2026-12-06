'use strict';
const crypto = require('crypto');
const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { config } = require('./config');

let s3 = new S3Client({ region: config.region });

function enabled() { return Boolean(config.s3Bucket); }

async function upload(taskId, file) {
  const safeName = file.originalname.replace(/[^\w.\-]/g, '_').slice(-120);
  const key = `tasks/${taskId}/${crypto.randomUUID()}-${safeName}`;
  await s3.send(new PutObjectCommand({
    Bucket: config.s3Bucket,
    Key: key,
    Body: file.buffer,
    ContentType: file.mimetype,
    ServerSideEncryption: 'AES256',
  }));
  return { key, name: file.originalname.slice(0, 255) };
}

async function remove(key) {
  if (!key) return;
  await s3.send(new DeleteObjectCommand({ Bucket: config.s3Bucket, Key: key }));
}

// The bucket is private; clients get a short-lived (5 min) pre-signed URL instead.
async function signedUrl(key, name) {
  return getSignedUrl(s3, new GetObjectCommand({
    Bucket: config.s3Bucket,
    Key: key,
    ResponseContentDisposition: `attachment; filename="${String(name).replace(/"/g, '')}"`,
  }), { expiresIn: 300 });
}

function setClient(c) { s3 = c; }

module.exports = { enabled, upload, remove, signedUrl, setClient };
