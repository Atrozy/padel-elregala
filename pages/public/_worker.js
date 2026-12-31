// The short address (pages.dev) hands every request to the Padel Elregala server, which serves the web app and the API.
export default {
  fetch(request, env) {
    return env.APP.fetch(request);
  },
};
