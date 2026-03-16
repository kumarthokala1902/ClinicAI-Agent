import React, { useState, useEffect, useRef } from 'react';
import { 
  Mic, 
  MicOff, 
  Calendar, 
  User, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  PhoneCall, 
  MessageSquare,
  Activity,
  ChevronRight,
  Plus,
  History,
  Languages,
  LogOut
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format } from 'date-fns';

import { auth, db } from './firebase';
import { signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut, User as FirebaseUser } from 'firebase/auth';
import { 
  getPatient, 
  savePatient, 
  getDoctors, 
  getAppointments, 
  testConnection,
  seedDoctors
} from './services/firebaseService';
import { connectToGeminiLive } from './services/geminiService';
import { useAudio } from './hooks/useAudio';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [patientData, setPatientData] = useState<any>(null);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [isLive, setIsLive] = useState(false);
  const [reasoning, setReasoning] = useState<string[]>([]);
  const [transcripts, setTranscripts] = useState<{text: string, isUser: boolean}[]>([]);
  const [latency, setLatency] = useState<number | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const sessionRef = useRef<any>(null);
  const lastSpeechEndRef = useRef<number>(0);
  const { isRecording, startRecording, stopRecording, playAudio, stopPlayback } = useAudio();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setIsAuthReady(true);
      if (u) {
        await seedDoctors();
        const data = await getPatient(u.uid);
        if (data) {
          setPatientData(data);
        } else {
          const newData = {
            id: u.uid,
            name: u.displayName || 'Guest',
            phone: '',
            email: u.email || '',
            languagePreference: 'en',
            lastInteraction: new Date().toISOString()
          };
          await savePatient(newData);
          setPatientData(newData);
        }
        loadClinicalData(u.uid);
      }
    });
    testConnection();
    return () => unsubscribe();
  }, []);

  const loadClinicalData = async (uid: string) => {
    const [docs, apts, patient] = await Promise.all([
      getDoctors(),
      getAppointments(uid),
      getPatient(uid)
    ]);
    setDoctors(docs || []);
    setAppointments(apts || []);
    if (patient) setPatientData(patient);
  };

  const handleLogin = async () => {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  };

  const handleLogout = async () => {
    await signOut(auth);
    setUser(null);
    setPatientData(null);
    setShowProfileMenu(false);
  };

  const toggleLiveSession = async () => {
    if (isLive) {
      sessionRef.current?.close();
      stopRecording();
      setIsLive(false);
    } else {
      if (!user || !patientData) return;

      const session = await connectToGeminiLive(
        {
          patientId: user.uid,
          patientName: patientData.name,
          language: patientData.languagePreference
        },
        {
          onAudioData: (base64) => {
            if (lastSpeechEndRef.current > 0) {
              const now = Date.now();
              setLatency(now - lastSpeechEndRef.current);
              lastSpeechEndRef.current = 0;
            }
            playAudio(base64);
          },
          onInterrupted: () => {
            stopPlayback();
          },
          onTranscription: (text, isUser) => {
            setTranscripts(prev => [...prev, { text, isUser }]);
            if (isUser) {
              lastSpeechEndRef.current = Date.now();
            }
          },
          onToolCall: (name, args) => {
            console.log(`Tool Call: ${name}`, args);
            // Refresh data after tool calls that modify state
            if (['bookAppointment', 'rescheduleAppointment', 'cancelAppointment', 'updatePreference'].includes(name)) {
              setTimeout(() => loadClinicalData(user.uid), 1000);
            }
          },
          onReasoning: (text) => {
            setReasoning(prev => [text, ...prev].slice(0, 10));
          }
        }
      );

      sessionRef.current = session;
      startRecording((base64) => {
        session.sendRealtimeInput({ media: { data: base64, mimeType: 'audio/pcm;rate=16000' } });
      });
      setIsLive(true);
    }
  };

  const triggerOutbound = () => {
    // In a real app, this would be triggered by a backend job.
    // Here we simulate it by starting a session with a specific prompt.
    toggleLiveSession();
    setTimeout(() => {
      sessionRef.current?.sendRealtimeInput({
        text: "Initiate an outbound reminder call for my upcoming appointment."
      });
    }, 2000);
  };

  const handleLanguageChange = async (newLang: string) => {
    if (!user || !patientData) return;
    const updatedData = { ...patientData, languagePreference: newLang, lastInteraction: new Date().toISOString() };
    setPatientData(updatedData);
    await savePatient(updatedData);
  };

  if (!isAuthReady) return <div className="min-h-screen bg-[#f5f5f5] flex items-center justify-center">Loading...</div>;

  if (!user) {
    return (
      <div className="min-h-screen bg-[#f5f5f5] flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white p-8 rounded-[32px] shadow-sm max-w-md w-full text-center"
        >
          <div className="w-16 h-16 bg-emerald-50 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Activity className="text-emerald-600 w-8 h-8" />
          </div>
          <h1 className="text-2xl font-semibold text-gray-900 mb-2">Aura Clinical</h1>
          <p className="text-gray-500 mb-8">Your real-time AI clinical assistant for seamless appointment booking.</p>
          <button 
            onClick={handleLogin}
            className="w-full bg-gray-900 text-white py-4 rounded-2xl font-medium hover:bg-gray-800 transition-colors flex items-center justify-center gap-2"
          >
            <User className="w-5 h-5" />
            Sign in with Google
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-gray-900 font-sans selection:bg-emerald-100">
      {/* Header */}
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center">
              <Activity className="text-white w-6 h-6" />
            </div>
            <span className="font-semibold text-xl tracking-tight">Aura Clinical</span>
          </div>
          
          <div className="flex items-center gap-4 relative">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-medium">{user.displayName}</p>
              <p className="text-xs text-gray-400">{patientData?.languagePreference === 'en' ? 'English' : patientData?.languagePreference === 'hi' ? 'Hindi' : patientData?.languagePreference === 'ta' ? 'Tamil' : patientData?.languagePreference === 'te' ? 'Telugu' : 'English'}</p>
            </div>
            <button 
              onClick={() => setShowProfileMenu(!showProfileMenu)}
              className="relative focus:outline-none"
            >
              <img 
                src={user.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.uid}`} 
                className="w-10 h-10 rounded-full border border-gray-200 hover:border-emerald-500 transition-colors"
                alt="Avatar"
                referrerPolicy="no-referrer"
              />
            </button>

            <AnimatePresence>
              {showProfileMenu && (
                <>
                  <div 
                    className="fixed inset-0 z-20" 
                    onClick={() => setShowProfileMenu(false)} 
                  />
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                    className="absolute right-0 top-full mt-2 w-64 bg-white rounded-2xl shadow-xl border border-gray-100 py-2 z-30"
                  >
                    <div className="px-4 py-3 border-b border-gray-50">
                      <p className="text-sm font-semibold text-gray-900">{user.displayName}</p>
                      <p className="text-xs text-gray-500 truncate">{user.email}</p>
                    </div>
                    <div className="py-1">
                      <button
                        onClick={handleLogout}
                        className="w-full px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50 flex items-center gap-2 transition-colors"
                      >
                        <LogOut className="w-4 h-4" />
                        Sign Out
                      </button>
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Stats & Appointments */}
        <div className="lg:col-span-8 space-y-8">
          {/* Welcome Card */}
          <div className="bg-white p-8 rounded-[32px] shadow-sm border border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <h2 className="text-3xl font-semibold mb-2">Welcome back, {patientData?.name.split(' ')[0]}</h2>
              <p className="text-gray-500">You have {appointments.filter(a => a.status === 'scheduled').length} upcoming appointments.</p>
            </div>
            <div className="flex gap-3">
              <button 
                onClick={triggerOutbound}
                className="px-6 py-3 bg-gray-50 text-gray-700 rounded-2xl font-medium hover:bg-gray-100 transition-colors flex items-center gap-2"
              >
                <PhoneCall className="w-4 h-4" />
                Test Outbound
              </button>
              <button 
                onClick={toggleLiveSession}
                className={cn(
                  "px-6 py-3 rounded-2xl font-medium transition-all flex items-center gap-2 shadow-lg shadow-emerald-200/50",
                  isLive ? "bg-red-500 text-white hover:bg-red-600" : "bg-emerald-600 text-white hover:bg-emerald-700"
                )}
              >
                {isLive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {isLive ? "End Session" : "Start Voice Booking"}
              </button>
            </div>
          </div>

          {/* Appointments Grid */}
          <section>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-xl font-semibold flex items-center gap-2">
                <Calendar className="w-5 h-5 text-emerald-600" />
                Upcoming Appointments
              </h3>
              <button className="text-sm font-medium text-emerald-600 hover:underline">View all</button>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AnimatePresence mode="popLayout">
                {appointments.filter(a => a.status === 'scheduled' || a.status === 'rescheduled').map((apt) => (
                  <motion.div 
                    layout
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    key={apt.id}
                    className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow"
                  >
                    <div className="flex justify-between items-start mb-4">
                      <div className="w-12 h-12 bg-gray-50 rounded-2xl flex items-center justify-center">
                        <User className="text-gray-400 w-6 h-6" />
                      </div>
                      <span className={cn(
                        "px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider",
                        apt.status === 'scheduled' ? "bg-emerald-50 text-emerald-600" : "bg-blue-50 text-blue-600"
                      )}>
                        {apt.status}
                      </span>
                    </div>
                    <h4 className="font-semibold text-lg mb-1">Dr. {doctors.find(d => d.id === apt.doctorId)?.name || 'Unknown'}</h4>
                    <p className="text-sm text-gray-400 mb-4">{doctors.find(d => d.id === apt.doctorId)?.specialty || 'General'}</p>
                    <div className="flex items-center gap-4 text-sm text-gray-500">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-4 h-4" />
                        {format(new Date(apt.startTime), 'MMM d, yyyy')}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-4 h-4" />
                        {format(new Date(apt.startTime), 'h:mm a')}
                      </div>
                    </div>
                  </motion.div>
                ))}
                {appointments.filter(a => a.status === 'scheduled' || a.status === 'rescheduled').length === 0 && (
                  <div className="col-span-full py-12 text-center bg-white rounded-3xl border border-dashed border-gray-200">
                    <Calendar className="w-12 h-12 text-gray-200 mx-auto mb-4" />
                    <p className="text-gray-400">No upcoming appointments. Start a voice session to book one!</p>
                  </div>
                )}
              </AnimatePresence>
            </div>
          </section>

          {/* Doctors List */}
          <section>
            <h3 className="text-xl font-semibold mb-6 flex items-center gap-2">
              <Activity className="w-5 h-5 text-emerald-600" />
              Available Specialists
            </h3>
            <div className="bg-white rounded-[32px] border border-gray-100 overflow-hidden shadow-sm">
              {doctors.map((doc, idx) => (
                <div key={doc.id} className={cn(
                  "p-6 flex items-center justify-between hover:bg-gray-50 transition-colors",
                  idx !== doctors.length - 1 && "border-b border-gray-50"
                )}>
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600 font-bold">
                      {doc.name.charAt(0)}
                    </div>
                    <div>
                      <p className="font-semibold">Dr. {doc.name}</p>
                      <p className="text-sm text-gray-400">{doc.specialty}</p>
                    </div>
                  </div>
                  <ChevronRight className="text-gray-300 w-5 h-5" />
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right Column: AI Insights & Activity */}
        <div className="lg:col-span-4 space-y-8">
          {/* Voice Session Panel */}
          <div className={cn(
            "bg-gray-900 text-white p-8 rounded-[32px] shadow-xl relative overflow-hidden min-h-[400px] flex flex-col transition-all duration-500",
            isRecording && "ring-2 ring-red-500/50 shadow-[0_0_30px_rgba(239,68,68,0.2)]"
          )}>
            <div className="relative z-10">
              <div className="flex items-center justify-between mb-8">
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold text-lg flex items-center gap-2">
                    <div className={cn("w-2 h-2 rounded-full", isLive ? "bg-red-500 animate-pulse" : "bg-gray-600")} />
                    Aura Voice
                  </h3>
                  {isRecording && (
                    <motion.span 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="text-[10px] font-bold text-red-500 flex items-center gap-1 uppercase tracking-tighter"
                    >
                      <span className="w-1.5 h-1.5 bg-red-500 rounded-full animate-ping" />
                      Live Recording
                    </motion.span>
                  )}
                </div>
                {latency && (
                  <span className="text-[10px] font-mono text-gray-500 uppercase tracking-widest">
                    Latency: {latency}ms
                  </span>
                )}
              </div>

              <div className="space-y-4 mb-8">
                <AnimatePresence mode="popLayout">
                  {transcripts.slice(-3).map((t, i) => (
                    <motion.div 
                      initial={{ opacity: 0, x: t.isUser ? 20 : -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      key={i}
                      className={cn(
                        "p-4 rounded-2xl text-sm max-w-[85%]",
                        t.isUser ? "bg-white/10 ml-auto text-right" : "bg-emerald-600/20 text-emerald-400"
                      )}
                    >
                      {t.text}
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>

            {/* Visualizer Placeholder */}
            {isLive && (
              <div className="flex-1 flex items-center justify-center gap-1">
                {[...Array(12)].map((_, i) => (
                  <motion.div
                    key={i}
                    animate={{ height: [10, 40, 10] }}
                    transition={{ repeat: Infinity, duration: 0.5, delay: i * 0.05 }}
                    className="w-1 bg-emerald-500/50 rounded-full"
                  />
                ))}
              </div>
            )}

            {!isLive && (
              <div className="flex-1 flex flex-col items-center justify-center text-center">
                <div className="w-20 h-20 bg-white/5 rounded-full flex items-center justify-center mb-4">
                  <Mic className="text-gray-600 w-8 h-8" />
                </div>
                <p className="text-gray-500 text-sm">Voice session inactive</p>
              </div>
            )}

            {/* Reasoning Trace */}
            <div className="mt-auto pt-6 border-t border-white/5">
              <p className="text-[10px] font-mono text-gray-500 uppercase tracking-widest mb-3">Reasoning Trace</p>
              <div className="space-y-2">
                {reasoning.map((r, i) => (
                  <p key={i} className="text-[11px] text-gray-400 font-mono line-clamp-1">
                    {">"} {r}
                  </p>
                ))}
              </div>
            </div>
          </div>

          {/* Patient Context */}
          <div className="bg-white p-8 rounded-[32px] shadow-sm border border-gray-100">
            <h3 className="font-semibold mb-6 flex items-center gap-2">
              <History className="w-5 h-5 text-emerald-600" />
              Patient Context
            </h3>
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-gray-50 rounded-xl flex items-center justify-center">
                    <Languages className="text-gray-400 w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 uppercase font-bold tracking-wider">Language</p>
                    <select 
                      value={patientData?.languagePreference || 'en'}
                      onChange={(e) => handleLanguageChange(e.target.value)}
                      className="text-sm font-medium bg-transparent border-none focus:ring-0 p-0 cursor-pointer hover:text-emerald-600 transition-colors appearance-none"
                    >
                      <option value="en">English</option>
                      <option value="hi">Hindi</option>
                      <option value="ta">Tamil</option>
                      <option value="te">Telugu</option>
                    </select>
                  </div>
                </div>
              </div>
              
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-gray-50 rounded-xl flex items-center justify-center">
                    <Clock className="text-gray-400 w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 uppercase font-bold tracking-wider">Last Interaction</p>
                    <p className="text-sm font-medium">{patientData?.lastInteraction ? format(new Date(patientData.lastInteraction), 'MMM d, h:mm a') : 'Never'}</p>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-gray-50">
                <p className="text-xs text-gray-400 uppercase font-bold tracking-wider mb-3">Recent Activity</p>
                <div className="space-y-3">
                  {appointments.slice(0, 3).map(apt => (
                    <div key={apt.id} className="flex items-center gap-2 text-xs">
                      {apt.status === 'scheduled' ? <CheckCircle2 className="w-3 h-3 text-emerald-500" /> : <XCircle className="w-3 h-3 text-red-400" />}
                      <span className="text-gray-500">{apt.status === 'scheduled' ? 'Booked' : 'Cancelled'} with Dr. {doctors.find(d => d.id === apt.doctorId)?.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
