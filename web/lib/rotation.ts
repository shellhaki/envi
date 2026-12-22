// Keep in sync with server/src/services/rotation.ts. The server always checks the stored value.
export function canRotate(key: string, value: string): boolean {
  if (!value.trim() || /^(?:NEXT_PUBLIC_|PUBLIC_|VITE_|REACT_APP_)/i.test(key)) return false;
  if (/(?:^|_)(?:URL|URI|HOST|PORT|PATH|EMAIL|REGION|ID|NAME|ENABLED|MODE|ENV|VERSION|TIMEOUT|DOMAIN|PUBLIC_KEY)$/i.test(key)) return false;
  if (/^(?:(?:true|false|null|yes|no|on|off|\d{1,15})$|\w+:\/\/|-----BEGIN |(?:sk|rk)_(?:live|test)_|sk-|gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA|ASIA|eyJ[\w-]+\.)/i.test(value.trim())) return false;
  return /(?:^|_)(?:SECRET|TOKEN|PASSWORD|PASSWD|KEY|SALT|CREDENTIAL)(?:_|$)/i.test(key)
    || (/^[A-Za-z0-9+/_=-]{16,}$/.test(value) && new Set(value).size >= 10 && /[a-z]/i.test(value) && (/\d/.test(value) || (/[A-Z]/.test(value) && /[a-z]/.test(value))));
}
