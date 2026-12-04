import { Badge } from '@/components/ui/badge';

export function CarrierStatusBadge({ active }: { active: boolean }) {
  return <Badge variant={active ? 'secondary' : 'outline'}>{active ? 'Active' : 'Inactive'}</Badge>;
}
