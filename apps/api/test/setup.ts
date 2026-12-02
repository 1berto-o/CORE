process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || 'test_access_secret_min_32_chars_long!!';
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || 'test_refresh_secret_min_32_chars_long!';
process.env.CSRF_SECRET = process.env.CSRF_SECRET || 'test_csrf_secret_min_32_chars_xxxx';
process.env.WORKER_INTERNAL_SECRET =
  process.env.WORKER_INTERNAL_SECRET || 'test_worker_internal_hmac_secret_min_32_chars!';
process.env.INTEGRATION_ENCRYPTION_KEY =
  process.env.INTEGRATION_ENCRYPTION_KEY || 'test_integration_encryption_key_min_32_chars!';
process.env.INTEGRATION_TOKEN_SECRET =
  process.env.INTEGRATION_TOKEN_SECRET || 'test_integration_token_secret_min_32_chars!';
process.env.MINIO_ACCESS_KEY = process.env.MINIO_ACCESS_KEY || 'coreminio';
process.env.MINIO_SECRET_KEY = process.env.MINIO_SECRET_KEY || 'coreminio_secret_change_me';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://core:core_dev_password_change_me@localhost:5432/core?schema=public';
