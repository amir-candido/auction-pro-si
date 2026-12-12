import ReactDOM from 'react-dom/client';
import { StaffApp } from './staff-app.tsx';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
const router = createBrowserRouter([{ path: '*', element: <StaffApp /> }]);
ReactDOM.createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
