import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import Header from '@/components/Header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDateTime } from '@/lib/utils';
import { History, User, Tag, Activity, Archive, Search, ChevronRight, Download, Shield, AlertTriangle } from 'lucide-react';
import { AuditLog } from '@/types';

const TARGET_TYPES = [
  'all', 'invoice', 'receipt', 'expense', 'patient', 'treatment_plan', 'phase',
  'case_request', 'production_job', 'production_stage', 'shipment',
  'inventory_item', 'inventory_transaction', 'settings_entity', 'user_role', 'user',
];

export default function AuditLogs() {
  const { user } = useAuth();
  const { isAdmin, role } = useRole();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('recent');
  const [targetTypeFilter, setTargetTypeFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    const fetch = async () => {
      let query = supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);

      if (activeTab === 'recent') {
        query = query.eq('is_archived', false);
      } else {
        query = query.eq('is_archived', true);
      }

      const { data } = await query;
      setLogs((data || []) as unknown as AuditLog[]);
      setLoading(false);
    };
    fetch();
  }, [activeTab]);

  const filteredLogs = useMemo(() => {
    return logs.filter(l => {
      // Search filter
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        if (!l.action.toLowerCase().includes(q) &&
            !l.user_name.toLowerCase().includes(q) &&
            !l.target_name.toLowerCase().includes(q) &&
            !(l.details || '').toLowerCase().includes(q)) return false;
      }
      // Target type filter
      if (targetTypeFilter !== 'all' && l.target_type !== targetTypeFilter) return false;
      // Severity filter
      if (severityFilter !== 'all' && (l as any).severity !== severityFilter) return false;
      // Date range
      if (dateFrom && l.created_at < dateFrom) return false;
      if (dateTo && l.created_at > dateTo + 'T23:59:59') return false;
      return true;
    });
  }, [logs, searchQuery, targetTypeFilter, severityFilter, dateFrom, dateTo]);

  const exportCsv = () => {
    const headers = ['Date', 'Action', 'Severity', 'User', 'Target Type', 'Target', 'Details', 'Old Value', 'New Value'];
    const rows = filteredLogs.map(l => [
      l.created_at, l.action, (l as any).severity || 'normal', l.user_name,
      l.target_type, l.target_name, l.details || '', l.old_value || '', l.new_value || '',
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-logs-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderLog = (log: AuditLog) => {
    const severity = (log as any).severity || 'normal';
    const isCritical = severity === 'critical';
    return (
      <div key={log.id} className={`p-3 rounded-lg border transition-colors ${isCritical ? 'border-destructive/30 bg-destructive/5 hover:bg-destructive/10' : 'border-border/50 bg-muted/20 hover:bg-muted/30'}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {isCritical && <AlertTriangle className="w-3.5 h-3.5 text-destructive" />}
            <Badge variant="outline" className="text-[10px] uppercase">{log.target_type}</Badge>
            <span className="text-sm font-semibold">{log.action}</span>
            {isCritical && <Badge variant="destructive" className="text-[9px]">CRITICAL</Badge>}
          </div>
          <span className="text-xs text-muted-foreground">{formatDateTime(log.created_at)}</span>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-1">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <User className="w-3 h-3" /> By: <span className="text-foreground font-medium">{log.user_name}</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Tag className="w-3 h-3" /> Target: <span className="text-foreground font-medium">{log.target_name}</span>
          </div>
        </div>
        <div className="mt-2 text-xs bg-background/50 p-2 rounded border border-border/30">
          <p className="text-muted-foreground">{log.details}</p>
          {(log.old_value || log.new_value) && (
            <div className="mt-1 flex items-center gap-2">
              <span className="text-destructive line-through">{log.old_value}</span>
              <ChevronRight className="w-3 h-3" />
              <span className="text-green-600 font-medium">{log.new_value}</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <Header title="Audit Logs" />
      <main className="container mx-auto px-4 py-6">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <CardTitle className="flex items-center gap-2"><History className="w-5 h-5 text-primary" /> System Activity Logs</CardTitle>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={exportCsv}>
                <Download className="w-3 h-3" /> Export CSV
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {/* Filters */}
            <div className="flex flex-wrap gap-2 mb-4">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input placeholder="Search logs..." className="pl-8 h-9" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
              </div>
              <Select value={targetTypeFilter} onValueChange={setTargetTypeFilter}>
                <SelectTrigger className="w-40 h-9 text-xs"><SelectValue placeholder="Target Type" /></SelectTrigger>
                <SelectContent>
                  {TARGET_TYPES.map(t => <SelectItem key={t} value={t} className="text-xs capitalize">{t === 'all' ? 'All Types' : t.replace(/_/g, ' ')}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={severityFilter} onValueChange={setSeverityFilter}>
                <SelectTrigger className="w-32 h-9 text-xs"><SelectValue placeholder="Severity" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Severity</SelectItem>
                  <SelectItem value="normal">Normal</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
              <Input type="date" className="w-36 h-9 text-xs" value={dateFrom} onChange={e => setDateFrom(e.target.value)} placeholder="From" />
              <Input type="date" className="w-36 h-9 text-xs" value={dateTo} onChange={e => setDateTo(e.target.value)} placeholder="To" />
            </div>

            {loading ? (
              <p className="text-center py-10 text-muted-foreground">Loading...</p>
            ) : (
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList className="mb-4">
                  <TabsTrigger value="recent" className="gap-2"><Activity className="w-4 h-4" /> Recent</TabsTrigger>
                  <TabsTrigger value="archived" className="gap-2"><Archive className="w-4 h-4" /> Archived</TabsTrigger>
                </TabsList>
                <TabsContent value="recent">
                  <ScrollArea className="h-[600px]">
                    <div className="space-y-3">
                      {filteredLogs.length === 0 ? (
                        <p className="text-center text-muted-foreground py-8">No logs found</p>
                      ) : filteredLogs.map(renderLog)}
                    </div>
                  </ScrollArea>
                </TabsContent>
                <TabsContent value="archived">
                  <ScrollArea className="h-[600px]">
                    <div className="space-y-3">
                      {filteredLogs.length === 0 ? (
                        <p className="text-center text-muted-foreground py-8">No archived logs</p>
                      ) : filteredLogs.map(renderLog)}
                    </div>
                  </ScrollArea>
                </TabsContent>
              </Tabs>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
