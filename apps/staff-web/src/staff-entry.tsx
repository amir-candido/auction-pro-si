// This is the browser entry point for the staff application. index.html loads
// main.tsx first; main.tsx chooses this file for staff URLs (or for the root
// URL when the live staff app is enabled).

// ReactDOM connects React components to elements in the browser's HTML page.
import ReactDOM from 'react-dom/client';
// StaffApp handles sign-in and chooses which staff screen to show.
import { StaffApp } from './staff-app.tsx';
// React Router tracks the browser URL and supplies navigation to components.
import { createBrowserRouter, RouterProvider } from 'react-router-dom';

// Create one router for this app. The '*' path matches any URL, so StaffApp
// receives every route and decides what to display based on the current path.
// The router also lets StaffApp use hooks such as useNavigate and useLocation.
const router = createBrowserRouter([{ path: '*', element: <StaffApp /> }]);

// Find the <div id="root"> in index.html and mount the React component tree
// inside it. The TypeScript '!' asserts that the element exists; it does not
// create the element or check for it at runtime, so index.html must provide it.
// RouterProvider makes this router available to StaffApp and its descendants.
ReactDOM.createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
