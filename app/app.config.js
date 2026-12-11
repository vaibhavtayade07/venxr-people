// google-services.json (Firebase, needed for Android push in 0015) stays out of git. EAS builds get it from the
// GOOGLE_SERVICES_JSON file variable in the preview environment; a local copy in app/ works for local builds.
module.exports = ({ config }) => ({
  ...config,
  android: { ...config.android, googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json' },
});
