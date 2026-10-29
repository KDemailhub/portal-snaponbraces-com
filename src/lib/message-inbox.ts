import { supabase } from '@/integrations/supabase/client';

export async function updateMessageInbox(orgId: string, ids: string[], action: 'archive' | 'restore' | 'tag', tag = '') {
  if (!orgId || !ids.length || ids.length > 500) throw new Error('Choose an organisation and between 1 and 500 messages');
  const { data, error } = await supabase.rpc('manage_message_inbox', { _org: orgId, _ids: ids, _action: action, _tag: tag });
  if (error) throw error;
  return data;
}