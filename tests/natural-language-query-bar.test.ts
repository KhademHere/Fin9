import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../contracts/data.js';
import { answerQuestionDeterministically } from '../src/ask/index.js';
import { Button } from '../src/components/Button';
import { Input } from '../src/components/Input';
import {
  DEFAULT_LEDGER_SAMPLE_QUESTIONS,
  NaturalLanguageQueryBar,
} from '../src/components/NaturalLanguageQueryBar';

function makeTestTxn(
  id: string,
  date: string,
  amountMinor: number,
  direction: 'in' | 'out',
  merchant: string,
  rawDescription: string,
  category: Transaction['category'],
  categoryLabel: string,
  isRecurring = false
): Transaction {
  return {
    id,
    date,
    amount_minor: amountMinor,
    currency: 'USD',
    direction,
    merchant,
    merchant_confidence: 1,
    raw_description: rawDescription,
    category,
    category_label: categoryLabel,
    category_confidence: 1,
    is_transfer: false,
    is_refund: false,
    is_recurring: isRecurring,
    source_row: {
      id,
      date,
      posted_date: date,
      account: 'Operating',
      tran_type: direction === 'in' ? 'CREDIT' : 'DEBIT',
      description: rawDescription,
      amount: (direction === 'out' ? -amountMinor / 100 : amountMinor / 100).toFixed(2),
      currency: 'USD',
    },
  };
}

const SAMPLE_UPLOADED_LEDGER: readonly Transaction[] = [
  makeTestTxn(
    'txn_1',
    '2025-11-12',
    3200000,
    'in',
    'Acme Enterprise ARR',
    'STRIPE PAYOUT ACME ENTERPRISE',
    'income',
    'Revenue & ARR'
  ),
  makeTestTxn(
    'txn_2',
    '2025-12-04',
    2850000,
    'in',
    'Northstar Corp',
    'WIRE NORTHSTAR CORP',
    'income',
    'Revenue & ARR'
  ),
  makeTestTxn(
    'txn_3',
    '2025-12-19',
    1975000,
    'in',
    'Stripe Payouts',
    'STRIPE MONTHLY SETTLEMENT',
    'income',
    'Revenue & ARR'
  ),
  makeTestTxn(
    'txn_4',
    '2025-12-08',
    42050,
    'out',
    'AWS Cloud',
    'AMAZON WEB SERVICES',
    'subscriptions',
    'Cloud & SaaS',
    true
  ),
  makeTestTxn(
    'txn_5',
    '2025-12-15',
    18500,
    'out',
    'Blue Bottle Coffee',
    'BLUE BOTTLE COFFEE',
    'coffee',
    'Coffee'
  ),
];

describe('NaturalLanguageQueryBar & design system Input/Button primitives', () => {
  it('answers "What was our total revenue last month?" accurately against uploaded ledger data', () => {
    const result = answerQuestionDeterministically(
      'What was our total revenue last month?',
      SAMPLE_UPLOADED_LEDGER
    );

    expect(result.answerable).toBe(true);
    expect(result.query.filters.direction).toBe('in');
    expect(result.query.filters.date_from).toBe('2025-12-01');
    expect(result.query.filters.date_to).toBe('2025-12-31');
    expect(result.value_minor).toBe(4825000);
    expect(result.formatted_answer).toBe('$48,250');
    expect(result.receipts).toHaveLength(2);
    expect(result.receipts.map((r) => r.merchant)).toEqual(['Northstar Corp', 'Stripe Payouts']);
  });

  it('renders Input and Button primitives with the design system CSS classes', () => {
    const inputHtml = renderToStaticMarkup(
      createElement(Input, { placeholder: 'What was our total revenue last month?' })
    );
    const buttonHtml = renderToStaticMarkup(
      createElement(Button, { variant: 'primary' }, 'Ask')
    );

    expect(inputHtml).toContain('class="fs-input-wrap"');
    expect(inputHtml).toContain('class="fs-input"');
    expect(inputHtml).toContain('placeholder="What was our total revenue last month?"');

    expect(buttonHtml).toContain('class="fs-btn fs-btn-primary"');
    expect(buttonHtml).toContain('>Ask</button>');
  });

  it('renders NaturalLanguageQueryBar with design system Input/Button, example questions, and active ledger context', () => {
    const initialResult = answerQuestionDeterministically(
      'What was our total revenue last month?',
      SAMPLE_UPLOADED_LEDGER
    );

    const html = renderToStaticMarkup(
      createElement(NaturalLanguageQueryBar, {
        transactions: SAMPLE_UPLOADED_LEDGER,
        datasetName: 'nimbus_fy2025.csv',
        initialQuery: 'What was our total revenue last month?',
        initialResult,
      })
    );

    expect(html).toContain('class="fs-query-card"');
    expect(html).toContain('class="fs-input has-leading-icon has-trailing-action"');
    expect(html).toContain('class="fs-btn fs-btn-primary fs-query-submit"');
    expect(html).toContain('nimbus_fy2025.csv · 5 transactions');
    expect(html).toContain('data-testid="nl-query-result"');
    expect(html).toContain('$48,250');
    expect(html).toContain('Northstar Corp');
    expect(html).toContain('Stripe Payouts');
    for (const q of DEFAULT_LEDGER_SAMPLE_QUESTIONS) {
      expect(html).toContain(q);
    }
  });

  it('renders an accessible empty state when no uploaded ledger transactions are loaded yet', () => {
    const html = renderToStaticMarkup(
      createElement(NaturalLanguageQueryBar, { transactions: [] })
    );

    expect(html).toContain('data-testid="nl-query-empty-state"');
    expect(html).toContain('No ledger uploaded yet');
    expect(html).toContain('disabled=""');
  });
});
