// Tells keys and passwords from ordinary settings by name, so counting them never opens a stored value.

// Values that reach the browser are public, whatever they are called.
const PUBLIC = /^(NEXT_PUBLIC|PUBLIC|VITE|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC)_|(^|_)(PUBLIC|PUBLISHABLE|ANON)_KEY$/;

// These addresses carry a password or work as one.
const SECRET_URL = /(^|_)(DATABASE|DB|POSTGRES|POSTGRESQL|PG|MYSQL|MONGO|MONGODB|REDIS|AMQP|RABBITMQ|WEBHOOK)_((\w+_)?(URL|URI|DSN))(_|$)|(^|_)CONNECTION_STRING$/;

// "TOKEN_TTL" and "AWS_ACCESS_KEY_ID" describe a key; they are not one.
const ABOUT_A_KEY = /_(ID|NAME|URL|URI|HOST|PORT|PATH|FILE|DIR|EXPIRY|EXPIRES|EXPIRES_IN|TTL|AGE|LENGTH|LIMIT|ROUNDS|ALGORITHM|PREFIX|HEADER|COUNT|SIZE|VERSION|ENABLED|REQUIRED|TIMEOUT|REGION|ISSUER|TYPE)$/;

const KEY = /(^|_)(KEY|KEYS|APIKEY|SECRET|SECRETS|TOKEN|PAT|PASSWORD|PASSWD|PASS|PWD|PASSPHRASE|CREDENTIAL|CREDENTIALS|SALT)(_|\d|$)/;

export function isKeyName(name: string): boolean {
  const normalised = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").toUpperCase();
  if (PUBLIC.test(normalised)) return false;
  if (SECRET_URL.test(normalised)) return true;
  return KEY.test(normalised) && !ABOUT_A_KEY.test(normalised);
}
