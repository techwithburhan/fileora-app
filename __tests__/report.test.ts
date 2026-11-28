/**
 * App 1.2.5: Report a problem sends only what the website's form expects, and never anything
 * from the files themselves.
 */
import { reportBody } from '../src/lib/report';

test('an Android report', () => {
  const b = reportBody({ category: 'quality', message: '  The table came out as text.  ', email: ' me@example.com ', tool: 'pdf2word', error: '' }, 'android', 34);
  expect(b).toMatchObject({ source: 'android', category: 'quality', tool: 'pdf2word', message: 'The table came out as text.', email: 'me@example.com', os: 'Android 34', website: '' });
  expect(typeof b.app_version).toBe('string');
});

test('an iPhone report keeps the message and error within the limits', () => {
  const b = reportBody({ category: 'problem', message: 'x'.repeat(2500), email: '', error: 'e'.repeat(400) }, 'ios', '18.1');
  expect(b.source).toBe('ios');
  expect(b.message.length).toBe(2000);
  expect(b.error.length).toBe(255);
  expect(b.os).toBe('iOS 18.1');
  expect(b.tool).toBe('');
});
