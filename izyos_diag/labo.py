# -*- coding: utf-8 -*-
"""Tests exécutés par le moteur lui-même (2.1) : charge processeur, test de chauffe en 3 phases,
benchmark processeur, test rapide de la mémoire vive, mesure disque de secours sous Windows.

La charge est produite par des fils d'exécution du moteur : SHA-256 et compression zlib travaillent hors du
verrou de Python, chaque fil occupe donc un cœur entier (100 % garanti, même fenêtre réduite), et tout
s'arrête avec le moteur.
"""
import hashlib
import os
import random
import sys
import threading
import time
import uuid
import zlib

THREADS = os.cpu_count() or 4

# bloc de travail : moitié compressible, moitié aléatoire (comme des données réelles)
_BLOCK = (b'IZYOS Diagnostic - Reparez, Reutilisez, Renouvelez. ' * 5000)[:256 * 1024] + os.urandom(256 * 1024)


def _low_priority():
    if sys.platform == 'win32':
        try:
            import ctypes
            ctypes.windll.kernel32.SetThreadPriority(ctypes.windll.kernel32.GetCurrentThread(), -2)   # le moteur reste fluide
        except Exception:
            pass


def _unit():
    """Une unité de travail : compression + empreinte d'un bloc de 512 Ko."""
    zlib.compress(_BLOCK, 6)
    hashlib.sha256(_BLOCK).digest()


class Burn:
    """Charge CPU sur n fils jusqu'à stop() ; compte les unités de travail (score)."""

    def __init__(self, threads=THREADS):
        self.n = threads
        self.stop_ev = threading.Event()
        self.counts = [0] * threads
        self.started = None
        self.ths = []

    def start(self):
        self.started = time.perf_counter()
        for i in range(self.n):
            th = threading.Thread(target=self._run, args=(i,), daemon=True)
            th.start()
            self.ths.append(th)
        return self

    def _run(self, i):
        _low_priority()
        while not self.stop_ev.is_set():
            _unit()
            self.counts[i] += 1

    def stop(self):
        self.stop_ev.set()
        for th in self.ths:
            th.join(2)
        return self.total()

    def total(self):
        return sum(self.counts)

    def rate(self):
        el = time.perf_counter() - (self.started or time.perf_counter())
        return self.total() / el if el > 0 else 0


def cpu_bench(seconds=4, progress=None):
    """Score processeur : unités de travail par seconde ×10, sur 1 cœur puis sur tous les fils."""
    res = {'threads': THREADS, 'engine': 'python'}
    for key, n in (('cpuSingle', 1), ('cpuMulti', THREADS)):
        if progress:
            progress('cpu1' if n == 1 else 'cpuN')
        b = Burn(n).start()
        time.sleep(0.5)                                   # montée en fréquence
        c0, t0 = b.total(), time.perf_counter()
        time.sleep(seconds)
        c1, t1 = b.total(), time.perf_counter()
        b.stop()
        res[key] = round((c1 - c0) / (t1 - t0) * 10)
    return res


# ---------------------------------------------------------------- mémoire vive

def available_mb():
    try:
        if sys.platform == 'win32':
            import ctypes

            class MS(ctypes.Structure):
                _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong), ('ullTotalPhys', ctypes.c_ulonglong),
                            ('ullAvailPhys', ctypes.c_ulonglong), ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong),
                            ('ullTotalVirtual', ctypes.c_ulonglong), ('ullAvailVirtual', ctypes.c_ulonglong), ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
            m = MS(); m.dwLength = ctypes.sizeof(MS)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
            return m.ullAvailPhys // 1048576
        if sys.platform == 'darwin':
            import subprocess
            out = subprocess.run(['vm_stat'], capture_output=True, text=True, timeout=5).stdout
            page = int((out.split('page size of ')[1].split(' ')[0]) if 'page size of' in out else 4096)
            free = sum(int(l.split(':')[1].strip().rstrip('.')) for l in out.splitlines()
                       if l.startswith(('Pages free', 'Pages inactive', 'Pages speculative', 'Pages purgeable')))
            return free * page // 1048576
        for l in open('/proc/meminfo'):
            if l.startswith('MemAvailable:'):
                return int(l.split()[1]) // 1024
    except Exception:
        pass
    return 2048


def ram_test(job, max_mb=2048):
    """Écrit puis relit 5 motifs sur une partie de la mémoire libre. Ne remplace pas memtest (la mémoire déjà
    occupée par le système n'est pas testée), mais révèle une barrette franchement défectueuse."""
    CH = 64 * 1048576
    avail = available_mb()
    mb = int(max(256, min(max_mb, avail * 0.5)) // 64 * 64)
    res = job['res']
    res.update({'testedMB': 0, 'availableMB': avail, 'patterns': 0, 'errors': 0, 'badChunks': 0, 'seconds': None})
    t0 = time.perf_counter()
    chunks = []
    try:
        job['stage'] = 'alloc'
        for _ in range(mb // 64):
            chunks.append(bytearray(CH))
        res['testedMB'] = len(chunks) * 64
        rnd = os.urandom(1048576)
        patterns = [b'\x00', b'\xff', b'\x55', b'\xaa', None]
        bad = set()
        for pi, p in enumerate(patterns):
            job['stage'] = f'motif {pi + 1}/5'
            for ci, c in enumerate(chunks):
                if p is None:                                         # bloc aléatoire décalé selon le morceau
                    k = (ci * 4099) % len(rnd)
                    blk = (rnd[k:] + rnd[:k]) * (CH // len(rnd))
                else:
                    blk = p * CH
                c[:] = blk
            for ci, c in enumerate(chunks):
                if p is None:
                    k = (ci * 4099) % len(rnd)
                    blk = (rnd[k:] + rnd[:k]) * (CH // len(rnd))
                else:
                    blk = p * CH
                if c != blk:
                    bad.add(ci)
                    mv, bv = memoryview(c), memoryview(blk)
                    for off in range(0, CH, 4096):
                        if mv[off:off + 4096] != bv[off:off + 4096]:
                            res['errors'] += 1
            res['patterns'] = pi + 1
            job['progress'] = round((pi + 1) / len(patterns) * 100)
        res['badChunks'] = len(bad)
    except MemoryError:
        res['raw'] = f'mémoire insuffisante pour réserver {mb} Mo'
    except Exception as e:
        res['raw'] = f'test mémoire : {e}'
    finally:
        chunks.clear()
        res['seconds'] = round(time.perf_counter() - t0, 1)


# ---------------------------------------------------------------- disque Windows (secours si winsat échoue)

def win_file_bench(job, folder):
    """Écriture / lecture d'un fichier de 1 Go sans cache Windows (FILE_FLAG_NO_BUFFERING)."""
    import ctypes
    import mmap
    from ctypes import wintypes
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    k32.CreateFileW.restype = wintypes.HANDLE
    k32.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    INVALID = wintypes.HANDLE(-1).value
    GENERIC_READ, GENERIC_WRITE = 0x80000000, 0x40000000
    NO_BUF, WRITE_THROUGH, DEL_CLOSE = 0x20000000, 0x80000000, 0x04000000
    path = os.path.join(folder, f'izyos_bench_{uuid.uuid4().hex}.tmp')
    BS = 4 * 1048576
    buf = mmap.mmap(-1, BS)                                              # tampon aligné sur une page
    buf.write(os.urandom(BS))
    addr = ctypes.addressof(ctypes.c_char.from_buffer(buf))
    n = wintypes.DWORD()
    res = job['res']
    try:
        job['stage'] = 'write'
        h = k32.CreateFileW(path, GENERIC_WRITE | GENERIC_READ, 0, None, 2, NO_BUF | WRITE_THROUGH, None)
        if h == INVALID:
            raise OSError(ctypes.get_last_error(), 'création du fichier de test')
        t = time.perf_counter(); total = 0
        while time.perf_counter() - t < 5 and total < 1024 ** 3:
            if not k32.WriteFile(h, ctypes.c_void_p(addr), BS, ctypes.byref(n), None):
                break
            total += n.value
        res['writeMBs'] = round(total / 1048576 / (time.perf_counter() - t), 1)
        k32.CloseHandle(h)
        job['stage'] = 'read'
        h = k32.CreateFileW(path, GENERIC_READ, 0, None, 3, NO_BUF | DEL_CLOSE, None)
        t = time.perf_counter(); rtot = 0
        while rtot < total:
            if not k32.ReadFile(h, ctypes.c_void_p(addr), BS, ctypes.byref(n), None) or n.value == 0:
                break
            rtot += n.value
        res['readMBs'] = round(rtot / 1048576 / max(0.001, time.perf_counter() - t), 1)
        job['stage'] = 'random'
        small = 4096
        blocks = max(1, total // small - 1)
        t = time.perf_counter(); cnt = 0
        while time.perf_counter() - t < 3:
            k32.SetFilePointerEx(h, ctypes.c_longlong(random.randrange(0, blocks) * small), None, 0)
            k32.ReadFile(h, ctypes.c_void_p(addr), small, ctypes.byref(n), None); cnt += 1
        res['randomReadMBs'] = round(cnt * small / 1048576 / (time.perf_counter() - t), 1)
        k32.CloseHandle(h)
        res['diskEngine'] = 'python'
    except Exception as e:
        res['raw'] = (res.get('raw') or '') + f' | mesure de secours : {e}'
    finally:
        try:
            os.remove(path)
        except Exception:
            pass


def mem_copy_bench(seconds=2.5):
    a = bytearray(128 * 1048576); b = bytearray(len(a))
    t = time.perf_counter(); n = 0
    while time.perf_counter() - t < seconds:
        b[:] = a; n += 1
    return round(n * len(a) / 1048576 / (time.perf_counter() - t), 1)


# ---------------------------------------------------------------- test de chauffe en 3 phases

class Cooling:
    """repos → charge → refroidissement ; mesures toutes les 0,5 s envoyées en direct à la fenêtre."""

    PERIOD = 0.5

    def __init__(self, read_thermal, read_power, log, charge_s=60, rest_s=15, cool_s=30):
        self.read_thermal, self.read_power, self.log = read_thermal, read_power, log
        self.plan = [('repos', rest_s), ('charge', charge_s), ('refroidissement', cool_s)]
        self.total_s = rest_s + charge_s + cool_s
        self.samples = []
        self.cond = threading.Condition()
        self.state = 'running'
        self.burn = None
        self.work = None
        self.t0 = None
        self.last_client = time.time()
        self.id = uuid.uuid4().hex[:8]
        self.stop_ev = threading.Event()
        self.th = threading.Thread(target=self._run, daemon=True)

    def start(self):
        self.t0 = time.perf_counter()
        self.th.start()
        return self

    def phase_at(self, t):
        acc = 0
        for name, dur in self.plan:
            acc += dur
            if t < acc:
                return name
        return 'fin'

    def _power_loop(self):
        while not self.stop_ev.is_set():
            try:
                self.power = self.read_power()
            except Exception:
                pass
            self.stop_ev.wait(2)

    def _run(self):
        self.power = None
        threading.Thread(target=self._power_loop, daemon=True).start()
        try:
            while not self.stop_ev.is_set():
                t = time.perf_counter() - self.t0
                ph = self.phase_at(t)
                if ph == 'charge' and self.burn is None:
                    self.burn = Burn().start()
                    self.log(f'Test de chauffe : charge sur {THREADS} fils.')
                if ph != 'charge' and self.burn is not None and self.work is None:
                    self.work = round(self.burn.rate() * 10)
                    self.burn.stop()
                if ph == 'fin':
                    self.state = 'done'
                    break
                if time.time() - self.last_client > 20:                # fenêtre fermée ou rechargée
                    self.state = 'abandoned'
                    self.log('Test de chauffe arrêté : la fenêtre ne suit plus le test.', 'yellow')
                    break
                try:
                    th = self.read_thermal()
                except Exception as e:
                    th = {'error': str(e)}
                s = {'i': len(self.samples), 't': round(time.perf_counter() - self.t0, 2), 'phase': ph, 'thermal': th,
                     'power': self.power, 'work': round(self.burn.rate() * 10) if self.burn and self.work is None else None}
                with self.cond:
                    self.samples.append(s)
                    self.cond.notify_all()
                wait = self.PERIOD - ((time.perf_counter() - self.t0) - t)
                if wait > 0:
                    self.stop_ev.wait(wait)
        finally:
            if self.burn is not None:
                if self.work is None:
                    self.work = round(self.burn.rate() * 10)
                self.burn.stop()
            if self.state == 'running':
                self.state = 'stopped'
            self.stop_ev.set()
            with self.cond:
                self.cond.notify_all()

    def stop(self):
        self.stop_ev.set()
        self.th.join(5)

    def info(self):
        return {'id': self.id, 'state': self.state, 'plan': [{'phase': p, 'seconds': s} for p, s in self.plan],
                'total': self.total_s, 'threads': THREADS, 'work': self.work, 'count': len(self.samples)}

    def wait_new(self, since, timeout=2.0):
        with self.cond:
            if len(self.samples) <= since and self.state == 'running':
                self.cond.wait(timeout)
            return self.samples[since:]
