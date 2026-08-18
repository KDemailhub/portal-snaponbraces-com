import { describe, it, expect, vi } from 'vitest';
vi.mock('@tanstack/react-router', () => ({ Link: (p: any) => p.children }));
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ZeroAccessPanel from '@/components/ZeroAccessPanel';

const text = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('ZeroAccessPanel two states', () => {
  it('NOT LINKED', () => {
    const t = text(<ZeroAccessPanel personName="ZZ TEST Sales" role="sales" linkedNames={[]} reachableAdmins={1} />);
    console.log('NOT LINKED >>', t);
    expect(t).toContain('You’re not linked to a clinic or lab yet');
  });
  it('LINKED, IDLE', () => {
    const t = text(<ZeroAccessPanel personName="Dr. Kavita" role="lab" linkedNames={['Dr. Kavita Kumar']} reachableAdmins={1} />);
    console.log('LINKED >>', t);
    expect(t).toContain('You’re linked to Dr. Kavita Kumar , but there are no cases under it yet');
    expect(t).not.toContain('not linked');
    expect(t).not.toContain('Message the administrator');
  });
});
