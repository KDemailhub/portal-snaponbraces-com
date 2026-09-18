import { useLocation, Link } from "@/lib/router-compat";
import { useEffect } from "react";
import SnaponLogo from "@/components/SnaponLogo";
import { Button } from "@/components/ui/button";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404: route not found:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-muted/30 p-6">
      <div className="mb-8"><SnaponLogo size={40} /></div>
      <div className="text-center max-w-md">
        <h1 className="mb-2 text-5xl font-bold text-primary">404</h1>
        <p className="mb-2 text-xl font-semibold">Page not found</p>
        <p className="mb-6 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved. If you reached this from a shared link, please contact your clinician for an updated link.
        </p>
        <Button asChild>
          <Link to="/">Return to portal</Link>
        </Button>
      </div>
      <p className="mt-10 text-xs text-muted-foreground">© Snap-on Braces · secure.snaponbraces.com</p>
    </div>
  );
};

export default NotFound;
