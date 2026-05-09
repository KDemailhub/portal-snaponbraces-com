import { Navigate } from 'react-router-dom';

/** Deep-link kept for backwards compatibility — canonical view lives at /inbox?view=next. */
export default function InboxNext() {
  return <Navigate to="/inbox?view=next" replace />;
}
