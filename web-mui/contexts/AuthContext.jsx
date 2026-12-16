import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { api, setAuthToken, getAuthToken } from '../api/client.js';

async function walletAddress(address) {
  const { getAddress } = await import('./wallet-address.js');
  return getAddress(address);
}

const STORAGE_KEY = 'otero:auth:v1';

const AuthContext = createContext(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

async function requestAccount() {
  if (!window.ethereum) throw new Error('no ethereum wallet found');
  const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
  if (!accounts?.length) throw new Error('wallet connection rejected');
  return walletAddress(accounts[0]);
}

async function signMessage(address, message) {
  return window.ethereum.request({
    method: 'personal_sign',
    params: [message, address],
  });
}

export function AuthProvider({ children }) {
  const [address, setAddress] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [role, setRole] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [ready, setReady] = useState(false);

  const checking = useRef(null);
  const restore = useCallback(async () => {
    checking.current?.abort();
    const controller = new AbortController();
    checking.current = controller;
    const token = getAuthToken();
    if (!token) {
      setReady(true);
      return;
    }
    try {
      const me = await api.getMe({ signal: controller.signal });
      const verified = await walletAddress(me.address);
      if (controller.signal.aborted || token !== getAuthToken()) return;
      setAddress(verified);
      setCanEdit(Boolean(me.canEdit));
      setRole(me.role || (me.canEdit ? 'admin' : 'user'));
    } catch (error) {
      if (controller.signal.aborted || token !== getAuthToken()) return;
      setAddress(null);
      setCanEdit(false);
      setRole(null);
      if (error.status !== 401 && error.status !== 403) return;
      setAuthToken(null);
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {}
    } finally {
      if (!controller.signal.aborted) setReady(true);
    }
  }, []);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) setAuthToken(stored);
    } catch {}
    restore();
    function recheck() {
      if (!document.hidden && getAuthToken()) restore();
    }
    document.addEventListener('visibilitychange', recheck);
    return () => {
      checking.current?.abort();
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [restore]);

  const logout = useCallback(() => {
    checking.current?.abort();
    setReady(true);
    setAuthToken(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
    setAddress(null);
    setCanEdit(false);
    setRole(null);
  }, []);

  useEffect(() => {
    if (!window.ethereum) return;
    const handleAccounts = (accounts) => {
      if (!accounts?.length || !accounts[0]) {
        logout();
      } else if (address && accounts[0].toLowerCase() !== address.toLowerCase()) {
        logout();
      }
    };
    window.ethereum.on?.('accountsChanged', handleAccounts);
    return () => {
      window.ethereum.removeListener?.('accountsChanged', handleAccounts);
    };
  }, [address, logout]);

  const login = useCallback(async () => {
    setConnecting(true);
    try {
      const account = await requestAccount();
      const message = await api.getNonce(account);
      const signature = await signMessage(account, message);
      const result = await api.verifyWallet(account, message.split('Nonce: ').pop(), signature);
      const normalized = await walletAddress(result.address);
      checking.current?.abort();
      setReady(true);
      setAuthToken(result.token);
      try {
        localStorage.setItem(STORAGE_KEY, result.token);
      } catch {}
      setAddress(normalized);
      setCanEdit(Boolean(result.canEdit));
      setRole(result.role || (result.canEdit ? 'admin' : 'user'));
      return normalized;
    } finally {
      setConnecting(false);
    }
  }, []);

  const value = {
    address,
    role,
    canEdit,
    isAuthenticated: Boolean(address),
    connecting,
    ready,
    login,
    logout,
    restore,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
