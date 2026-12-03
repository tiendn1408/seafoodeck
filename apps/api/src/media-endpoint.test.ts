import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicEndpoint } from './media';

test('publicEndpoint: S3_PUBLIC_ENDPOINT when set, PUBLIC_ORIGIN when unset or empty (as compose)', () => {
  const origin = 'https://learn.example';
  assert.equal(
    publicEndpoint({ S3_PUBLIC_ENDPOINT: 'https://media.example', PUBLIC_ORIGIN: origin }),
    'https://media.example',
  );
  assert.equal(publicEndpoint({ PUBLIC_ORIGIN: origin }), origin);
  assert.equal(publicEndpoint({ S3_PUBLIC_ENDPOINT: '', PUBLIC_ORIGIN: origin }), origin);
  assert.equal(publicEndpoint({ S3_PUBLIC_ENDPOINT: '  ', PUBLIC_ORIGIN: origin }), origin);
  assert.equal(publicEndpoint({}), undefined);
  assert.equal(publicEndpoint({ S3_PUBLIC_ENDPOINT: '', PUBLIC_ORIGIN: '' }), undefined);
});
