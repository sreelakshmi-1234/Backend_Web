let SecretsManagerClient, GetSecretValueCommand;
try {
  const awsSm = require("@aws-sdk/client-secrets-manager");
  SecretsManagerClient = awsSm.SecretsManagerClient;
  GetSecretValueCommand = awsSm.GetSecretValueCommand;
} catch (e) {
  // Graceful fallback if @aws-sdk/client-secrets-manager is not yet installed in local dev
}

const SECRET_ID = "atidi/dev/cashfree";
const BASE_URL = process.env.CASHFREE_ENV === "prod" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg";
const CACHE_MS = 5 * 60 * 1000;

let cachedCredentials = null;
let cacheExpiresAt = 0;

async function getCashfreeSandboxConfig() {
  if (cachedCredentials && Date.now() < cacheExpiresAt) {
    return {
      baseUrl: BASE_URL,
      headers: {
        "Content-Type": "application/json",
        "x-client-id": cachedCredentials.appId,
        "x-client-secret": cachedCredentials.secretKey,
        "x-api-version": "2025-01-01",
      },
    };
  }

  // 1. Try AWS Secrets Manager if available (e.g. on AWS deployment server)
  if (SecretsManagerClient && GetSecretValueCommand) {
    try {
      const client = new SecretsManagerClient({ region: "ap-south-2" });
      const result = await client.send(
        new GetSecretValueCommand({ SecretId: SECRET_ID })
      );

      if (result && result.SecretString) {
        let secret;
        try {
          secret = JSON.parse(result.SecretString);
        } catch {
          secret = null;
        }

        const appId = secret?.CASHFREE_CLIENT_ID;
        const secretKey = secret?.CASHFREE_CLIENT_SECRET;

        if (typeof appId === "string" && appId.trim() && typeof secretKey === "string" && secretKey.trim()) {
          cachedCredentials = { appId: appId.trim(), secretKey: secretKey.trim() };
          cacheExpiresAt = Date.now() + CACHE_MS;
          return {
            baseUrl: BASE_URL,
            headers: {
              "Content-Type": "application/json",
              "x-client-id": cachedCredentials.appId,
              "x-client-secret": cachedCredentials.secretKey,
              "x-api-version": "2025-01-01",
            },
          };
        }
      }
    } catch (awsErr) {
      console.warn("[CashfreeConfig] AWS Secrets Manager check failed, falling back to env:", awsErr.message);
    }
  }

  // 2. Fallback to process.env if AWS Secrets Manager is unavailable
  const envAppId = process.env.CASHFREE_APP_ID;
  const envSecret = process.env.CASHFREE_SECRET_KEY;
  if (envAppId && envSecret) {
    cachedCredentials = { appId: envAppId.trim(), secretKey: envSecret.trim() };
    cacheExpiresAt = Date.now() + CACHE_MS;
    return {
      baseUrl: BASE_URL,
      headers: {
        "Content-Type": "application/json",
        "x-client-id": cachedCredentials.appId,
        "x-client-secret": cachedCredentials.secretKey,
        "x-api-version": "2025-01-01",
      },
    };
  }

  throw new Error("Cashfree credentials unavailable via AWS Secrets Manager or environment variables.");
}

module.exports = { getCashfreeSandboxConfig };
