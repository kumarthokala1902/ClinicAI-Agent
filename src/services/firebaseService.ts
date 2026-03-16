import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  query, 
  where, 
  onSnapshot,
  getDocFromServer
} from 'firebase/firestore';
import { db, auth } from '../firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  
  if (errorMessage.includes('Missing or insufficient permissions')) {
    console.error(`Permission Error: Missing or insufficient permissions for ${operationType} on ${path}. Please check your Firebase security rules or project permissions.`);
  }

  const errInfo: FirestoreErrorInfo = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error Details: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const testConnection = async () => {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
};

export const getPatient = async (patientId: string) => {
  try {
    const docRef = doc(db, 'patients', patientId);
    const docSnap = await getDoc(docRef);
    return docSnap.exists() ? docSnap.data() : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `patients/${patientId}`);
  }
};

export const savePatient = async (patient: any) => {
  try {
    await setDoc(doc(db, 'patients', patient.id), patient, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `patients/${patient.id}`);
  }
};

export const getDoctors = async () => {
  try {
    const querySnapshot = await getDocs(collection(db, 'doctors'));
    return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'doctors');
  }
};

export const getAppointments = async (patientId: string) => {
  try {
    const q = query(collection(db, 'appointments'), where('patientId', '==', patientId));
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'appointments');
  }
};

export const bookAppointment = async (appointment: any) => {
  try {
    await setDoc(doc(db, 'appointments', appointment.id), appointment);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `appointments/${appointment.id}`);
  }
};

export const updateAppointment = async (appointmentId: string, updates: any) => {
  try {
    await updateDoc(doc(db, 'appointments', appointmentId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${appointmentId}`);
  }
};

export const seedDoctors = async () => {
  try {
    const doctors = [
      { id: 'doc1', name: 'Arjun Mehta', specialty: 'Cardiology', availability: {} },
      { id: 'doc2', name: 'Priya Sharma', specialty: 'Pediatrics', availability: {} },
      { id: 'doc3', name: 'Vikram Singh', specialty: 'Dermatology', availability: {} },
      { id: 'doc4', name: 'Ananya Iyer', specialty: 'Neurology', availability: {} },
    ];
    for (const docData of doctors) {
      await setDoc(doc(db, 'doctors', docData.id), docData);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorMessage.includes('Missing or insufficient permissions')) {
      console.warn("Seeding doctors failed: Missing or insufficient permissions. Please check your Firebase security rules or project permissions.");
    } else {
      console.warn("Seeding doctors failed:", error);
    }
  }
};
