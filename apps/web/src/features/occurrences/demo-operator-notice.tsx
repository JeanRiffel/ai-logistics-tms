import { Info } from 'lucide-react';

/**
 * Says plainly who the web app declares as the actor of occurrence steps. There is no sign-in, so
 * this is a configured demo identity, not the person at the keyboard.
 */
export function DemoOperatorNotice({ operator }: { operator: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        No sign-in yet: every step taken here is recorded as{' '}
        <span className="font-medium text-foreground">{operator}</span>, a demo identity set in the
        web server&apos;s <code>DEMO_OPERATOR</code> setting. It is not verified.
      </p>
    </div>
  );
}
