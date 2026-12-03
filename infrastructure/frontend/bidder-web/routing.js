// CloudFront invokes this function for viewer requests using the default cache behavior.
// The bidder app uses browser-side routing, so a direct visit to an app page needs the
// same HTML entry document as a visit to the root of the site.
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  // Parameters occupy one path segment. Dots and spaces are excluded so a file-like
  // request is not accidentally rewritten to an HTML page with a successful status.
  var segment = '[^/ .]+';
  // Keep these route shapes aligned with the bidder application's BrowserRouter.
  // Unknown paths and requests for files are left for the origin to handle.
  var routes = [
    /^\/$/,
    /^\/(login|signup|account|account\/details|my-auctions|invoices|registration-examples)$/,
    new RegExp('^/invoices/' + segment + '$'),
    new RegExp('^/auctions/' + segment + '(/register|/lots(/' + segment + ')?)?$')
  ];

  // Change only the URI; CloudFront keeps the rest of the request, including its query.
  if (routes.some(function (route) { return route.test(uri); })) {
    request.uri = '/index.html';
  }
  return request;
}
