import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Landing from './pages/Landing';
import Auth from './pages/Auth';
import Workspace from './pages/Workspace';
import { api, session } from './lib/api';
import { Brand } from './components/ui';
function Protected({ user, children }) {
  const location = useLocation();
  return user ? children : <Navigate to="/login" replace state={{ from:location.pathname }}/>;
}
function Application() {
  const [user,setUser] = useState(null), [checking,setChecking] = useState(() => Boolean(session.get()));
  useEffect(()=>{
    const controller = new AbortController();
    if (session.get()) api('/auth/me',{signal:controller.signal}).then(data=>setUser(data.user)).catch(error=>{if(error.name!=='AbortError')session.clear();}).finally(()=>{if(!controller.signal.aborted)setChecking(false);});
    const expire = () => { session.clear(); setUser(null); };
    window.addEventListener('helix:expired',expire);
    return ()=>{controller.abort();window.removeEventListener('helix:expired',expire);};
  },[]);
  function authenticate({user,token}) { session.set(token);setUser(user); }
  function logout() { session.clear();setUser(null); }
  if(checking) return <div className="boot-screen"><Brand/><span className="loading-line"/><p>Opening your workspace…</p></div>;
  return <Routes><Route path="/" element={<Landing/>}/><Route path="/login" element={<Auth user={user} onAuthenticate={authenticate}/>}/><Route path="/register" element={<Auth key="register" register user={user} onAuthenticate={authenticate}/>}/><Route path="/workspace/*" element={<Protected user={user}><Workspace user={user} onLogout={logout}/></Protected>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes>;
}
export default function App() { return <BrowserRouter><Application/></BrowserRouter>; }
