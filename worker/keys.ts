export interface StoredKeys {
  ANTHROPIC_KEY?: SecretsStoreSecret;
  AZURE_KEY?: SecretsStoreSecret;
  GEMINI_KEY?: SecretsStoreSecret;
  PREVIEW_KEY?: SecretsStoreSecret;
}

export async function readKey(env: StoredKeys, name: keyof StoredKeys) {
  try {
    return await env[name]?.get();
  } catch {
    console.error("Secrets Store could not read " + name);
    return;
  }
}
