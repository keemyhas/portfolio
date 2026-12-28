/* Shared configuration for the portfolio admin pages and Worker. */
window.PORTFOLIO_CONFIG = {
  owner: 'keemyhas',
  repo: 'portfolio',
  branch: 'main',
  repoUrl: 'https://github.com/keemyhas/portfolio',
  contentPath: 'content.json',
  uploadPaths: {
    project: 'assets/uploads/projects/',
    about: 'assets/uploads/about/'
  },
  siteUrl: '', // leave empty to use the live origin at runtime
  workerUrl: 'https://portfolio.abdulhakzcool.workers.dev', // live counter API used by the GitHub Pages mirror
  labels: {
    app: 'Portfolio Overwatch',
    issuer: 'The Dev Doctor'
  },
  auth: {
    workflowPath: '.github/workflows/overwatch-auth.yml',
    issueTitle: 'Overwatch Auth'
  },
  keys: {
    token: 'pf_gh_token',
    totp: 'pf_overwatch_totp',
    sessionToken: 'pf_overwatch_session_token',
    sessionExp: 'pf_overwatch_session_exp',
    drafts: 'pf_overwatch_drafts_v1',
    status: 'pf_overwatch_publish_status_v1',
    teamOnboarded: 'pf_overwatch_team_onboarded_v1'
  },
  sessionMs: 10 * 60 * 1000,
  seedAudit: {
    title: 'Dr. Hassan A. A. | Medical Officer, Clinical Innovator, Founder',
    description: 'Portfolio of Dr. Hassan A. A., Medical Officer and Clinical Innovator building calmer, safer clinical systems where medicine meets software.',
    ogTitle: 'Dr. Hassan A. A. | Medical Officer, Clinical Innovator, Founder',
    canonical: '/',
    jsonLdCount: 1
  }
};
