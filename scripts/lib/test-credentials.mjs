// Use a disposable account on an isolated local test instance. Never log credentials.
export function readTestCredentials(env = process.env) {
  const username = env.METUBE_TEST_USERNAME;
  const password = env.METUBE_TEST_PASSWORD;
  if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password.length) {
    throw new Error('Set METUBE_TEST_USERNAME and METUBE_TEST_PASSWORD for a disposable test account.');
  }
  return [username, password];
}
