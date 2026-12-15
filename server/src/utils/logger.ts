import pino from 'pino';

export const REDACT_PATHS = [
  'email',
  'phone',
  'address',
  'usn',
  'fullName',
  'full_name',
  'MONGODB_URI',
  'mongodbUri',
  'MONGODB_URL',
  'mongodbUrl',
  'accessKeyId',
  'secretAccessKey',
  'req.headers.authorization',
  'req.headers.cookie',
  '*.email',
  '*.phone',
  '*.address',
  '*.usn',
  '*.fullName',
  '*.full_name',
  '*.MONGODB_URI',
  '*.mongodbUri',
  '*.MONGODB_URL',
  '*.mongodbUrl',
  '*.accessKeyId',
  '*.secretAccessKey',
];

export function createLogger(destination?: pino.DestinationStream) {
  const options: pino.LoggerOptions = {
    level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
  };

  return destination ? pino(options, destination) : pino(options);
}
