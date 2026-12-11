#!/usr/bin/env node
/**
 * 鉴权契约验证 (Phase 2)
 *
 * 鉴权流程含随机 nonce 与时间戳，无法用 golden 逐字节比对，因此改为
 * **行为断言**：两个实现必须对同一组输入给出同样的接受/拒绝判定和同样的
 * 响应形状。这是 auth 模块唯一有意义的等价性证明。
 *
 * 用法:
 *   node scripts/verify-auth-contract.mjs --base http://127.0.0.1:8090
 *   node scripts/verify-auth-contract.mjs --compare http://127.0.0.1:3100 http://127.0.0.1:8090
 */
import { privateKeyToAccount } from 'viem/accounts';

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
function flag(name) {
  return args.includes(`--${name}`);
}

// Anvil key #0. Deterministic so both implementations face the same signer.
const TEST_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok && detail) console.log(`  ✗ ${name}: ${detail}`);
}

async function fetchJSON(url, init) {
  const res = await fetch(url, init);
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body, headers: res.headers };
}

/** Full login flow: nonce -> sign -> verify -> use token. */
async function loginFlow(base) {
  const account = privateKeyToAccount(TEST_KEY);

  const nonceRes = await fetchJSON(`${base}/api/auth/nonce?address=${account.address}`);
  if (nonceRes.status !== 200) {
    return { ok: false, detail: `nonce status ${nonceRes.status}`, stage: 'nonce' };
  }
  if (typeof nonceRes.body?.nonce !== 'string' || typeof nonceRes.body?.message !== 'string') {
    return { ok: false, detail: 'nonce response missing fields', stage: 'nonce' };
  }
  // The message must embed the checksummed address and the nonce verbatim.
  if (!nonceRes.body.message.includes(account.address)) {
    return { ok: false, detail: 'message does not contain the address', stage: 'nonce' };
  }
  if (!nonceRes.body.message.includes(nonceRes.body.nonce)) {
    return { ok: false, detail: 'message does not contain the nonce', stage: 'nonce' };
  }
  if (!nonceRes.body.message.startsWith('Otero wants you to sign in with your Ethereum account:')) {
    return { ok: false, detail: 'unexpected message preamble', stage: 'nonce' };
  }

  const signature = await account.signMessage({ message: nonceRes.body.message });
  const verifyRes = await fetchJSON(`${base}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address: account.address, nonce: nonceRes.body.nonce, signature }),
  });
  if (verifyRes.status !== 200) {
    return { ok: false, detail: `verify status ${verifyRes.status}`, stage: 'verify' };
  }
  const { address, role, canEdit, token } = verifyRes.body || {};
  if (address !== account.address) {
    return { ok: false, detail: `address ${address} != ${account.address}`, stage: 'verify' };
  }
  if (typeof role !== 'string' || typeof canEdit !== 'boolean' || typeof token !== 'string') {
    return { ok: false, detail: 'verify response shape wrong', stage: 'verify' };
  }

  const meRes = await fetchJSON(`${base}/api/auth/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (meRes.status !== 200) {
    return { ok: false, detail: `me status ${meRes.status}`, stage: 'me' };
  }
  if (meRes.body?.address !== account.address || meRes.body?.role !== role) {
    return { ok: false, detail: '/me disagrees with /verify', stage: 'me' };
  }

  return { ok: true, token, role, canEdit, address: account.address };
}

/** Negative cases that must behave identically. */
async function negativeCases(base, validToken) {
  const account = privateKeyToAccount(TEST_KEY);
  const out = [];

  // 1) nonce with an invalid address
  let r = await fetchJSON(`${base}/api/auth/nonce?address=not-an-address`);
  out.push([
    'nonce invalid address -> 400',
    r.status === 400 && r.body?.error === 'invalid address',
  ]);

  // 2) nonce with no address
  r = await fetchJSON(`${base}/api/auth/nonce`);
  out.push(['nonce missing address -> 400', r.status === 400]);

  // 3) verify with a bogus signature
  const n = await fetchJSON(`${base}/api/auth/nonce?address=${account.address}`);
  r = await fetchJSON(`${base}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      address: account.address,
      nonce: n.body.nonce,
      signature: '0x' + '11'.repeat(65),
    }),
  });
  out.push([
    'verify bogus signature -> 401',
    r.status === 401 && r.body?.error === 'invalid signature',
  ]);

  // 4) replaying the same nonce must fail (single-use)
  const sig = await account.signMessage({ message: n.body.message });
  r = await fetchJSON(`${base}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address: account.address, nonce: n.body.nonce, signature: sig }),
  });
  out.push(['verify after nonce consumed -> 401', r.status === 401]);

  // 5) verify with missing fields
  r = await fetchJSON(`${base}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address: account.address }),
  });
  out.push(['verify missing fields -> 400', r.status === 400]);

  // 6) /me without a token
  r = await fetchJSON(`${base}/api/auth/me`);
  out.push(['me without token -> 401', r.status === 401 && r.body?.error === 'unauthorized']);

  // 7) /me with a malformed token
  r = await fetchJSON(`${base}/api/auth/me`, { headers: { authorization: 'Bearer not.a.token' } });
  out.push(['me malformed token -> 401', r.status === 401]);

  // 8) /me with a tampered valid token.
  // Flip a character in the middle of the signature segment so it always
  // changes, and cannot accidentally reproduce the original when the last
  // character happens to equal the replacement.
  const parts = validToken.split('.');
  const sigSeg = parts[2] || '';
  const mid = Math.floor(sigSeg.length / 2);
  const replacement = sigSeg[mid] === 'A' ? 'B' : 'A';
  const newSig = sigSeg.slice(0, mid) + replacement + sigSeg.slice(mid + 1);
  const tampered = [parts[0], parts[1], newSig].join('.');
  r = await fetchJSON(`${base}/api/auth/me`, { headers: { authorization: `Bearer ${tampered}` } });
  out.push(['me tampered token -> 401', r.status === 401]);

  return out;
}

async function main() {
  const compareIdx = args.indexOf('--compare');

  if (compareIdx >= 0) {
    const a = args[compareIdx + 1];
    const b = args[compareIdx + 2];
    if (!a || !b) {
      console.error('--compare needs two base URLs');
      process.exit(1);
    }
    console.log(`Comparing ${a} (reference) vs ${b}\n`);

    const la = await loginFlow(a);
    const lb = await loginFlow(b);
    check('reference login flow', la.ok, la.detail);
    check('target login flow', lb.ok, lb.detail);

    if (la.ok && lb.ok) {
      check('role matches across implementations', la.role === lb.role, `${la.role} vs ${lb.role}`);
      check(
        'canEdit matches across implementations',
        la.canEdit === lb.canEdit,
        `${la.canEdit} vs ${lb.canEdit}`,
      );
      // A token minted by one implementation must be accepted by the other.
      const cross = await fetchJSON(`${b}/api/auth/me`, {
        headers: { authorization: `Bearer ${la.token}` },
      });
      check(
        'token from reference accepted by target',
        cross.status === 200 && cross.body?.address === la.address,
        `status ${cross.status}`,
      );
    }

    const negA = await negativeCases(a, la.ok ? la.token : 'x.y.z');
    const negB = await negativeCases(b, lb.ok ? lb.token : 'x.y.z');
    for (let i = 0; i < Math.max(negA.length, negB.length); i++) {
      const [nameA, okA] = negA[i] || ['(missing)', false];
      const [nameB, okB] = negB[i] || ['(missing)', false];
      check(nameA, okA);
      check(`${nameB.replace('->', '[target] ->')}`, okB);
    }
  } else {
    const base = arg('base', 'http://127.0.0.1:8090');
    const flow = await loginFlow(base);
    check('login flow', flow.ok, flow.detail);
    if (flow.ok) {
      const neg = await negativeCases(base, flow.token);
      for (const [name, ok] of neg) check(name, ok);
    }
  }

  const pass = results.filter((r) => r.ok).length;
  console.log('');
  console.log(`鉴权契约：${pass}/${results.length} 通过`);
  if (!flag('verbose')) {
    for (const r of results.filter((r) => !r.ok)) {
      console.log(`  ✗ ${r.name}${r.detail ? ': ' + r.detail : ''}`);
    }
  }
  process.exit(pass === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error('fatal:', err);
  process.exit(1);
});
