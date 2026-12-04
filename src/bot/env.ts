try {
  process.loadEnvFile?.('.env')
} catch {
  // .env may not exist if environment variables are injected externally.
}
