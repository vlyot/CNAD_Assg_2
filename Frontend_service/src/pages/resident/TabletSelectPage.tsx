import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Tablet, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useTabletAuth } from '@/context/TabletAuthContext';

interface TabletInfo {
  tabletId: string;
  unitId: string;
  unitNumber: string | null;
  loggedInUsers: Array<{ id: string; username: string }>;
}

export function TabletSelectPage() {
  const navigate = useNavigate();
  const { configureTablet } = useTabletAuth();
  const [tablets, setTablets] = useState<TabletInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTablets = async () => {
    try {
      // Fetch all tablets without authentication (for development)
      const response = await fetch('http://localhost:3001/api/tablets');

      if (!response.ok) {
        throw new Error('Failed to fetch tablets');
      }

      const data = await response.json();
      setTablets(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tablets');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchTablets();
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchTablets();
  };

  const handleSelectTablet = (tablet: TabletInfo) => {
    // Store tablet config in localStorage (no auth token needed for development)
    configureTablet(tablet.tabletId, '', '');

    // Navigate to profile select
    navigate('/resident/profiles');
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-10 p-8">
      {error && (
        <Alert variant="destructive" className="max-w-2xl">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="text-center">
        <div className="flex items-center justify-center gap-4 mb-2">
          <h1 className="text-4xl font-bold">Select a Tablet</h1>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleRefresh}
            disabled={isRefreshing}
            title="Refresh tablet list"
          >
            <RefreshCw className={`size-5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
        <p className="text-muted-foreground text-lg">
          Choose which tablet to simulate
        </p>
      </div>

      {tablets.length === 0 ? (
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center">
            <Tablet className="size-16 mx-auto mb-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold mb-2">No Tablets Available</h2>
            <p className="text-muted-foreground mb-4">
              No tablets have been registered yet. Create a unit in the admin dashboard to
              automatically register a tablet.
            </p>
            <Button onClick={() => navigate('/login')}>Go to Admin Login</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl">
          {tablets.map((tablet) => (
            <Card
              key={tablet.tabletId}
              className="cursor-pointer transition-all hover:scale-105 hover:border-primary/50"
              onClick={() => handleSelectTablet(tablet)}
            >
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Tablet className="size-5" />
                  {tablet.unitNumber || tablet.tabletId}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 text-sm">
                  <div>
                    <span className="text-muted-foreground">Tablet ID:</span>
                    <br />
                    <span className="font-mono text-xs">{tablet.tabletId}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Residents:</span>
                    <br />
                    {tablet.loggedInUsers.length === 0 ? (
                      <span className="text-xs">None logged in</span>
                    ) : (
                      <span className="text-xs">
                        {tablet.loggedInUsers.map((u) => u.username).join(', ')}
                      </span>
                    )}
                  </div>
                </div>
                <Button className="w-full mt-4" size="sm">
                  Select Tablet
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
