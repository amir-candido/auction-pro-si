function handler(event) {
  var request = event.request;
  var uri = request.uri;
  var segment = '[^/ .]+';
  var routes = [
    /^\/$/,
    /^\/(login|signup|account|account\/details|my-auctions|invoices|registration-examples)$/,
    new RegExp('^/invoices/' + segment + '$'),
    new RegExp('^/auctions/' + segment + '(/register|/lots(/' + segment + ')?)?$')
  ];

  if (routes.some(function (route) { return route.test(uri); })) {
    request.uri = '/index.html';
  }
  return request;
}
