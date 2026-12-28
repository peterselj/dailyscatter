// Google Apps Script: starts the "Post results to WhatsApp" GitHub job every
// 10 minutes. GitHub's own schedule is best-effort and often skips runs for
// hours, so this is the reliable clock. Setup steps are in docs/whatsapp.md
// ("A reliable clock").
//
// Needs a Script Property named GITHUB_TOKEN: a fine-grained GitHub token with
// access to only the repos listed below and "Actions: Read and write".

// Your own copy? Change this to your GitHub "owner/repo". One clock can start the
// job for several copies of the game: list each one, and give the token access to all.
var REPOS = ['peterselj/dailyscatter', 'peterselj/scatter-pals'];

function pokeDailyScatter() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('Add a Script Property named GITHUB_TOKEN first.');
  // One repo's trouble doesn't hold up the others; any that has failed 3 runs in a
  // row is reported at the end.
  const errors = REPOS.map((repo, i) => pokeOne(props, token, repo, i === 0 ? 'FAILURES_IN_A_ROW' : 'FAILURES_IN_A_ROW:' + repo)).filter(Boolean);
  if (errors.length) throw new Error(errors.join(' | '));
}

function pokeOne(props, token, repo, counter) {
  // GitHub (or Google) sometimes errors for a moment. Try a few times, and only
  // report a failure (which sends Google's failure email) after 3 runs in a row
  // have failed, i.e. half an hour. A single blip stays quiet.
  let problem = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = poke(token, repo);
      const code = res.getResponseCode();
      if (code === 204) { problem = ''; break; }
      problem = 'GitHub said ' + code + ' for ' + repo + ': ' + res.getContentText();
      if (code < 500) break; // 401/403/404 won't fix themselves by retrying
    } catch (e) {
      problem = String(e && e.message || e);
    }
    Utilities.sleep(5000 * attempt);
  }
  const failures = problem ? Number(props.getProperty(counter) || 0) + 1 : 0;
  props.setProperty(counter, String(failures));
  if (problem && failures < 3) console.log('Blip, will retry in 10 minutes: ' + problem);
  return failures >= 3 ? problem + ' (' + failures + ' runs in a row)' : '';
}

function poke(token, repo) {
  return UrlFetchApp.fetch(
    'https://api.github.com/repos/' + repo + '/actions/workflows/post-results.yml/dispatches',
    {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
      payload: JSON.stringify({ ref: 'main' }),
      muteHttpExceptions: true,
    },
  );
}
