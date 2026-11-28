import { type LucideIcon } from 'lucide-react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export interface KpiCardProps {
  title: string;
  value: string;
  hint: string;
  icon: LucideIcon;
}

export function KpiCard({ title, value, hint, icon: Icon }: KpiCardProps) {
  return (
    <Card className="gap-2">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardDescription>{title}</CardDescription>
          <Icon className="size-4 text-muted-foreground" aria-hidden />
        </div>
        <CardTitle className="text-3xl font-semibold tabular-nums">{value}</CardTitle>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardHeader>
    </Card>
  );
}
