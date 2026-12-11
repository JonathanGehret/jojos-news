// Starts the Daily Digest GitHub workflow on time.
//
// GitHub's own `schedule:` trigger is best-effort: in Nov/Dec 2026 the 02:13 UTC
// run started 7-14 hours late and sometimes not at all. A workflow_dispatch via
// the API starts within seconds, so Cloudflare's (punctual) cron fires it instead.
//
// It fires twice a morning (06:30 and 07:30 Berlin). The digest checks email_logs
// first, so the second run exits early if the first one already sent; it only
// matters when the first one failed.

function berlinHour(date) {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Berlin',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(date)
  );
}

async function dispatch(env) {
  const url = `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${env.WORKFLOW_FILE}/dispatches`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'jojos-news-trigger',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (res.status !== 204) {
    throw new Error(`GitHub dispatch failed: ${res.status} ${await res.text()}`);
  }
}

export default {
  async scheduled(controller, env) {
    const now = new Date(controller.scheduledTime);
    const hour = berlinHour(now);
    const wanted = env.BERLIN_HOURS.split(',').map(Number);

    // Three UTC slots cover both CET and CEST; skip the one that is off-hour today.
    if (!wanted.includes(hour)) {
      console.log(`Berlin hour ${hour} not in ${env.BERLIN_HOURS}, skipping`);
      return;
    }

    let lastError;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await dispatch(env);
        console.log(`Dispatched ${env.WORKFLOW_FILE} (Berlin hour ${hour}, attempt ${attempt})`);
        return;
      } catch (error) {
        lastError = error;
        console.error(`Attempt ${attempt} failed:`, error.message);
        await new Promise((r) => setTimeout(r, 10000));
      }
    }
    // Rethrow so the failure shows up as an error in the Workers dashboard.
    throw lastError;
  },
};
