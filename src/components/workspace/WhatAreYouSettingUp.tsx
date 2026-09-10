/**
 * "What are you setting up?" — the plain-language chooser at the top of
 * Workspace Setup.
 *
 * Three different objects were being confused with each other: an
 * organisation (a tenant, with logins and its own people), a record (the
 * clinic / lab / company / vendor / doctor that work and money are booked
 * to), and a person (someone who signs in). This says which is which and
 * sends you to the right place, instead of leaving it to be inferred.
 */
import { Link } from '@/lib/router-compat';
import { Building2, BookUser, UserPlus, ArrowRight } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface Props {
  /** Switches the Workspace Setup tab (same signature as the page's setTab). */
  onGo: (tab: string) => void;
}

export default function WhatAreYouSettingUp({ onGo }: Props) {
  const items = [
    {
      icon: Building2,
      title: 'An organisation',
      body: 'A separate business with its own people and logins — a partner clinic or lab you are giving access to.',
      hint: 'Creates a tenant. Its owner can then invite their own people.',
      action: () => onGo('organisations'),
      label: 'Set up an organisation',
    },
    {
      icon: BookUser,
      title: 'A record to book work to',
      body: 'A clinic, lab, company, vendor or doctor that cases, invoices and orders are attached to. No login is created.',
      hint: 'Use this when you only need a name to file work under.',
      action: () => onGo('records'),
      label: 'Add a record',
    },
    {
      icon: UserPlus,
      title: 'A person who signs in',
      body: 'Somebody who needs a login. They see nothing until they are linked to an organisation or a record.',
      hint: 'Their access comes from that link — not from the login itself.',
      action: () => onGo('people'),
      label: 'Add a person',
    },
  ];

  return (
    <Card className="p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold">What are you setting up?</h3>
        <p className="text-xs text-muted-foreground">
          These are three different things. Picking the wrong one is how the same name ends up existing twice.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {items.map((it) => (
          <div key={it.title} className="flex flex-col rounded-lg border p-3">
            <div className="mb-1.5 flex items-center gap-2">
              <it.icon className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">{it.title}</span>
            </div>
            <p className="text-xs text-muted-foreground">{it.body}</p>
            <p className="mt-1 text-[11px] text-muted-foreground/80">{it.hint}</p>
            <Button variant="outline" size="sm" className="mt-3 gap-1 self-start" onClick={it.action}>
              {it.label} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Not sure who can see what?{' '}
        <Link to="/admin/data-quality" className="underline">
          Check the access summary
        </Link>
        .
      </p>
    </Card>
  );
}
