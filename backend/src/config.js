export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  db: {
    host: process.env.DB_HOST || 'db',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'lms_app',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'lms'
  },
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 12),
  resetTtlMinutes: Number(process.env.RESET_TTL_MINUTES || 1440),
  frontendOrigins: (process.env.FRONTEND_ORIGINS || 'http://localhost:8080,http://127.0.0.1:8080')
    .split(',').map((s) => s.trim()).filter(Boolean),
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 10),
  defaultLoanDays: Number(process.env.LOAN_DAYS || 14),
  defaultMaxLoans: Number(process.env.MAX_LOANS || 5),
  trustProxy: process.env.TRUST_PROXY === 'true'
};
