// Server-to-server callers only: pg_cron and other jobs send the Vault
// pipeline secret in x-pipeline-secret, and edge functions calling each other
// send the service-role key as a bearer token.
export function isPipelineCaller(headers: Headers, pipelineSecret: string, serviceRoleKey: string): boolean {
  const bearer = headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const provided = headers.get("x-pipeline-secret") ?? "";
  return (serviceRoleKey.length > 0 && bearer === serviceRoleKey)
    || (pipelineSecret.length > 0 && provided === pipelineSecret);
}
