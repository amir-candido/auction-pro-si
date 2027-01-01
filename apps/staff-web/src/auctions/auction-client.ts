/**
 * Auction client: the staff screen's interface to auction HTTP operations.
 *
 * The screen calls named methods such as saveAuction and publishAuction. This
 * module chooses the URL, HTTP method, JSON body and expected response type,
 * then turns unsuccessful HTTP responses into messages for the screen. It does
 * not store auctions or decide whether a change is permitted.
 *
 * Request flow:
 *   Auction screen -> this client -> injected StaffRequest -> API -> database
 *
 * The normal StaffRequest comes from staff-session.ts. It adds the /api prefix,
 * bearer token and JSON content type. The API authenticates and parses requests;
 * PostgreSQL checks current staff access, auction state and version. Responses
 * travel back through the same layers. The screen owns editing state, immediate
 * validation, confirmation, refreshes and conflict recovery.
 *
 * This file uses TypeScript types to describe requests and responses. Types are
 * checked during development and removed from the JavaScript; they do not
 * validate data received over HTTP. See contracts/auctions.ts for the shared
 * wire shapes and auction-client.test.ts for examples of these calls.
 */

// `import type` imports names for type checking only, not runtime values.
// StaffAuction is a staff-facing response; SaveAuctionRequest is the editable
// details plus the version sent when creating or saving an auction.
import type { StaffAuction, SaveAuctionRequest, CreateAuctionRequest } from '../../../../contracts/auctions.ts';

// A StaffRequest is a function (path, optional RequestInit) => Promise<Response>.
// Supplying it from outside keeps session handling separate and makes the client
// testable with a fake request function.
import type { StaffRequest } from '../staff-session.ts';

// `export` makes this class available to callers. `extends Error` gives it the
// standard Error behavior, including a message, while retaining the HTTP status.
// The screen uses `instanceof AuctionError` and status 409 for conflicts.
export class AuctionError extends Error {
  // `readonly` prevents reassignment in TypeScript; it does not freeze the
  // property at runtime. `number` is a type annotation.
  readonly status: number;
  constructor(status: number, message: string) {
    // A derived class calls super before using `this`; Error stores the message.
    super(message);
    this.status = status;
  }
}

// This factory returns an object of methods that all capture the supplied
// `request` in a closure. It does not send a request until a method is called.
export function auctionClient(request: StaffRequest) {
  // `async` makes the result a Promise. `<T>` is a generic type parameter: each
  // caller selects the expected parsed JSON type. `init?` means the standard
  // Fetch RequestInit options are optional. Promise<T> describes the eventual
  // result; none of these annotations checks the response at runtime.
  async function operation<T>(path: string, init?: RequestInit): Promise<T> {
    // `await` pauses this function until request settles. A network failure or
    // an error thrown by request propagates; only a returned Response is mapped
    // below. The normal staff session handles 401 itself by expiring the session
    // and throwing before a Response reaches this function.
    const response = await request(path, init);
    // Fetch's `ok` is true for HTTP status codes 200 through 299. Error response
    // bodies are not read: messages are selected solely from the status code.
    if (!response.ok) {
      // This nested conditional expression (`condition ? value : otherValue`)
      // selects one message. A 409 covers stale or unavailable auctions, so the
      // wording deliberately does not claim a single cause. Any other status
      // gets the generic service message, including 401 if an injected request
      // returns it instead of handling it as the normal staff session does.
      const message =
        response.status === 403
          ? 'Your staff account is not active.'
          : response.status === 409
            ? 'This auction changed or is unavailable. Reload the list and select it again before retrying.'
            : response.status === 400
              ? 'Check the auction details, including the start time, time zone, premium and deposit.'
              : 'The auction service is unavailable.';
      // Throwing rejects the Promise, allowing the screen to show the message
      // and inspect the status when it needs a specific recovery flow.
      throw new AuctionError(response.status, message);
    }
    // Parse successful response JSON. `as Promise<T>` is a TypeScript assertion,
    // not validation: malformed or empty JSON rejects, and valid JSON with an
    // unexpected shape is not detected here. Current routes return JSON on success.
    return response.json() as Promise<T>;
  }
  // Each property below is an arrow function. Calling it invokes operation;
  // the angle-bracket type argument specifies its expected response shape.
  return {
    // No RequestInit is supplied, so Fetch defaults to GET. The result is an
    // array of staff auction records; the screen, not this client, stores it.
    listAuctions: () => operation<StaffAuction[]>('/staff/auctions'),
    // Template literals use backticks and ${...} interpolation. Encoding the ID
    // makes it one URL path component; the API also validates the ID. DELETE
    // sends the version the screen last loaded. The screen asks for confirmation;
    // the server decides whether this draft can actually be deleted.
    deleteDraft: (id: string, version: number) =>
      operation<{ deleted: boolean }>(`/staff/auctions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        // `{ version }` is shorthand for `{ version: version }`. Fetch sends a
        // string body, so JSON.stringify converts the object to JSON text.
        body: JSON.stringify({ version }),
      }),
    // The first save sends all editable details and a version to POST. The API
    // creates and saves the draft in one transaction, returning ID and version.
    createWithDetails: (details: CreateAuctionRequest) =>
      operation<{ id: string; version: number }>('/staff/auctions', {
        method: 'POST',
        body: JSON.stringify(details),
      }),
    // PUT saves an existing auction's editable fields. The version in details
    // lets the server reject a stale edit instead of overwriting a newer one.
    // IDs are encoded here as in deleteDraft.
    saveAuction: (id: string, details: SaveAuctionRequest) =>
      operation<{ version: number }>(`/staff/auctions/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(details),
      }),
    // POST asks to publish the saved auction at the supplied version. The screen
    // provides immediate validation; the server and database make the final
    // decision. A 409 becomes AuctionError so the screen can require a reload.
    publishAuction: (id: string, version: number) =>
      operation<{ version: number }>(`/staff/auctions/${encodeURIComponent(id)}/publish`, {
        method: 'POST',
        body: JSON.stringify({ version }),
      }),
  };
}
