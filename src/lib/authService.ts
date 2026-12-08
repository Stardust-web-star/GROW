import { collection, getDocs, getDoc, doc, updateDoc } from 'firebase/firestore';
import { db, saveUserToCloud, saveAppStateToCloud } from './firebase';
import { UserAccount } from '../types';
import { INITIAL_USERS } from '../data/initialUsers';

const PETUGAS_ROW_SEED_STORAGE_KEY = 'grow_petugasrow_seeded_v1';

async function hasPetugasRowBeenSeededOnce(): Promise<boolean> {
  try {
    if (localStorage.getItem(PETUGAS_ROW_SEED_STORAGE_KEY) === 'true') {
      return true;
    }
  } catch {}
  try {
    const stateSnap = await getDoc(doc(db, 'app_state', 'global'));
    if (stateSnap.exists() && stateSnap.data()?.petugasRowSeededV1 === true) {
      try {
        localStorage.setItem(PETUGAS_ROW_SEED_STORAGE_KEY, 'true');
      } catch {}
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function loginWithCloudOrLocal(
  rawUserId: string,
  rawPassword: string
): Promise<UserAccount> {
  const targetId = rawUserId.trim().toUpperCase();
  const inputPassword = rawPassword.trim();

  // 1. Check live Firestore users collection first so edits/deletions in Management User apply immediately
  let firestoreChecked = false;
  let firestoreHasUsers = false;

  try {
    const usersRef = collection(db, 'users');
    const qSnap = await getDocs(usersRef);
    firestoreChecked = true;
    firestoreHasUsers = !qSnap.empty;

    let matchedUser: UserAccount | null = null;
    qSnap.forEach((docSnap) => {
      const u = docSnap.data() as UserAccount;
      if (
        u.userId.trim().toUpperCase() === targetId ||
        (u.email && u.email.trim().toLowerCase() === targetId.toLowerCase())
      ) {
        matchedUser = u;
      }
    });

    if (matchedUser) {
      const user = matchedUser as UserAccount;
      if (user.status === 'Nonaktif') {
        throw new Error('Akun ini sedang dinonaktifkan oleh Administrator. Hubungi ULP Baguala.');
      }
      if (user.password !== inputPassword) {
        throw new Error('Password yang Anda masukkan salah. Silakan coba lagi.');
      }

      // Update lastLogin in Firestore
      try {
        await updateDoc(doc(db, 'users', user.id), {
          lastLogin: new Date().toISOString().split('T')[0]
        });
      } catch (err) {
        console.warn('Could not update last login date:', err);
      }

      const { password: _, ...safeUser } = user;
      return safeUser as UserAccount;
    }

    // If Firestore already has users, do not bypass deleted accounts using local fallback,
    // EXCEPT one-time sync if built-in petugasrow has never been seeded to Firestore yet.
    if (firestoreHasUsers) {
      const petugasRowPreset = INITIAL_USERS.find((u) => u.userId.toLowerCase() === 'petugasrow');
      const matchesPetugasRowPreset =
        petugasRowPreset &&
        (petugasRowPreset.userId.trim().toUpperCase() === targetId ||
          (petugasRowPreset.email && petugasRowPreset.email.trim().toLowerCase() === targetId.toLowerCase()));

      if (matchesPetugasRowPreset && petugasRowPreset) {
        const alreadySeeded = await hasPetugasRowBeenSeededOnce();
        if (!alreadySeeded) {
          if (petugasRowPreset.password !== inputPassword) {
            throw new Error('Password yang Anda masukkan salah. Silakan coba lagi.');
          }
          const today = new Date().toISOString().split('T')[0];
          const syncedUser: UserAccount = { ...petugasRowPreset, lastLogin: today };
          try {
            await saveUserToCloud(syncedUser);
            await saveAppStateToCloud({ petugasRowSeededV1: true });
            try {
              localStorage.setItem(PETUGAS_ROW_SEED_STORAGE_KEY, 'true');
            } catch {}
          } catch {}
          const { password: _, ...safeUser } = syncedUser;
          return safeUser as UserAccount;
        }
      }

      throw new Error('User ID atau Email tidak terdaftar dalam sistem GROW.');
    }
  } catch (err: any) {
    // Re-throw explicit auth rejections (wrong password, disabled account, user not found in populated Firestore)
    if (
      firestoreChecked &&
      firestoreHasUsers &&
      err?.message &&
      (err.message.includes('Password yang Anda masukkan salah') ||
        err.message.includes('dinonaktifkan') ||
        err.message.includes('tidak terdaftar'))
    ) {
      throw err;
    }
    console.warn('Firestore user lookup error:', err);
  }

  // 2. Fallback to local server endpoint when Firestore is empty/unreachable/quota-limited
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: targetId, password: inputPassword })
    });
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.user) {
        return data.user;
      }
    } else if (res.status === 401 || res.status === 403) {
      const errData = await res.json().catch(() => null);
      if (errData?.error) {
        throw new Error(errData.error);
      }
    }
  } catch (e: any) {
    if (
      e?.message &&
      (e.message.includes('Password yang Anda masukkan salah') ||
        e.message.includes('dinonaktifkan') ||
        e.message.includes('tidak terdaftar'))
    ) {
      throw e;
    }
    // Backend unreachable (e.g., deployed statically), fallback to built-in presets
  }

  // 3. Final offline fallback to built-in official accounts (9925045ZY & petugasrow)
  const fallback = INITIAL_USERS.find(
    (u) =>
      u.userId.trim().toUpperCase() === targetId ||
      (u.email && u.email.trim().toLowerCase() === targetId.toLowerCase())
  );

  if (fallback) {
    if (fallback.status === 'Nonaktif') {
      throw new Error('Akun ini sedang dinonaktifkan oleh Administrator. Hubungi ULP Baguala.');
    }
    if (fallback.password !== inputPassword) {
      throw new Error('Password yang Anda masukkan salah. Silakan coba lagi.');
    }
    const { password: _, ...safeUser } = fallback;
    return safeUser as UserAccount;
  }

  throw new Error('User ID atau Email tidak terdaftar dalam sistem GROW.');
}
