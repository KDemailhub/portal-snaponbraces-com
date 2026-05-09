import { Navigate } from 'react-router-dom';

/** Deep-link kept for backwards compatibility — canonical view lives at /inbox?view=all. */
export default function InboxAll() {
  return <Navigate to="/inbox?view=all" replace />;
}
