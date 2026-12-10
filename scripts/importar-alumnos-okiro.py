#!/usr/bin/env python3
"""
Carga única de planes y alumnos de OKIRO desde el Excel exportado del sistema anterior.

- Por defecto es una SIMULACIÓN: no escribe nada, solo informa qué haría.
- Con --apply crea los planes y los alumnos (SIN correo de bienvenida), les asigna su plan activo y
  una contraseña temporal distinta a cada uno (la app los obliga a cambiarla al primer ingreso).
  Las contraseñas quedan en un CSV local (okiro-contrasenas-temporales.csv): bórralo después de enviarlas.
- Es repetible: no duplica planes ni alumnos que ya existen (compara nombre de plan y correo).
- La contraseña del administrador se pide por teclado (no queda en el historial ni en archivos).

Uso:
  python3 scripts/importar-alumnos-okiro.py "ruta/al/excel.xlsx"            # simulación
  python3 scripts/importar-alumnos-okiro.py "ruta/al/excel.xlsx" --apply    # carga real
"""
import argparse, csv, getpass, json, os, secrets, sys, time, urllib.request, urllib.error
from datetime import datetime
import openpyxl

# Planes de OKIRO (según la imagen de planes). Precios en CLP (sin decimales).
PLANES = {
    'Plan Karen':   dict(maxClasses=8,    priceCents=58000,  durationDays=30, description='8 clases al mes'),
    'Plan Annie':   dict(maxClasses=12,   priceCents=68000,  durationDays=30, description='12 clases al mes'),
    'Plan Chelsea': dict(maxClasses=16,   priceCents=78000,  durationDays=30, description='16 clases al mes'),
    'Plan Fran':    dict(maxClasses=20,   priceCents=83000,  durationDays=30, description='20 clases al mes'),
    'Plan Grace':   dict(maxClasses=24,   priceCents=93000,  durationDays=30, description='24 clases al mes'),
    'Plan Murph':   dict(maxClasses=None, priceCents=100000, durationDays=30, description='Clases ilimitadas'),
    'Day Pass':     dict(maxClasses=1,    priceCents=12000,  durationDays=1,  description='Una clase'),
    'Open Box':     dict(maxClasses=None, priceCents=60000,  durationDays=30, description='Open Box'),
}
# Correos que no se cargan: cuentas de prueba del sistema anterior y la administradora (ya existe en el box)
# Sin caracteres ambiguos (0/O, 1/l/I) para que se puedan dictar o copiar sin errores
ALFABETO = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
CSV_PASSWORDS = 'okiro-contrasenas-temporales.csv'


def password_temporal(largo=10):
    return ''.join(secrets.choice(ALFABETO) for _ in range(largo))


EXCLUIR = {'coach@coach.com', 'admin@nfit.app', 'okirobox.cl@gmail.com'}


def rut_valido(num: str, dv: str) -> bool:
    s, m = 0, 2
    for c in reversed(num):
        s += int(c) * m
        m = 2 if m == 7 else m + 1
    r = 11 - (s % 11)
    esperado = '0' if r == 11 else 'K' if r == 10 else str(r)
    return esperado == dv.upper()


def normaliza_rut(v):
    t = str(v).strip().replace('.', '').replace('-', '').replace(' ', '')
    if t in ('', 'None') or not t[:-1].isdigit():
        return None, False
    num, dv = t[:-1], t[-1].upper()
    if not (7 <= len(num) <= 8) or not rut_valido(num, dv):
        return None, True  # había un RUT pero es inválido
    return f'{num}-{dv}', False


def normaliza_tel(v):
    t = ''.join(c for c in str(v) if c.isdigit())
    if not t or str(v).strip() in ('-', 'None'):
        return None
    return '+' + t if t.startswith('56') and len(t) == 11 else t


def fecha(s):
    return datetime.strptime(str(s).strip(), '%d/%m/%Y')


class Api:
    def __init__(self, base, slug, email, password):
        self.base, self.slug, self.email, self.password = base.rstrip('/'), slug, email, password
        self.token = None
        self.login()

    def raw(self, method, path, body=None, auth=True):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header('Content-Type', 'application/json')
        if auth and self.token:
            req.add_header('Authorization', f'Bearer {self.token}')
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, json.loads(r.read() or b'null')
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.loads(e.read() or b'null')
            except Exception:
                return e.code, None

    def login(self):
        st, d = self.raw('POST', '/auth/login', {'email': self.email, 'password': self.password, 'gymSlug': self.slug}, auth=False)
        if st != 200:
            sys.exit(f'No se pudo iniciar sesión ({st}): {d}')
        if d['user'].get('role') != 'ADMIN' and d['user'].get('role') != 'SUPER_ADMIN':
            sys.exit('Ese usuario no es administrador del gimnasio.')
        self.token = d['token']

    def call(self, method, path, body=None):
        st, d = self.raw(method, path, body)
        if st == 401:  # el token dura 15 min: se renueva
            self.login()
            st, d = self.raw(method, path, body)
        return st, d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('xlsx')
    ap.add_argument('--apply', action='store_true', help='escribir de verdad (sin esto solo simula)')
    ap.add_argument('--slug', default='okiro')
    ap.add_argument('--base-url', default='https://api-production-ff3c.up.railway.app/api')
    a = ap.parse_args()

    ws = openpyxl.load_workbook(a.xlsx).active
    filas = [(i, r) for i, r in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2) if any(r)]

    email = input('Correo del administrador de OKIRO: ').strip()
    api = Api(a.base_url, a.slug, email, getpass.getpass('Contraseña (no se muestra): '))
    modo = 'CARGA REAL' if a.apply else 'SIMULACIÓN (no se escribe nada)'
    print(f'\n== {modo} en el gimnasio "{a.slug}" ==\n')

    # 1) Planes
    st, existentes = api.call('GET', '/plans?includeInactive=true')
    if st != 200:
        sys.exit(f'No pude leer los planes ({st}): {existentes}')
    plan_id = {p['name']: p['id'] for p in existentes}
    for nombre, cfg in PLANES.items():
        if nombre in plan_id:
            print(f'Plan ya existe: {nombre}')
        elif a.apply:
            st, d = api.call('POST', '/plans', dict(name=nombre, currency='CLP', **{k: v for k, v in cfg.items() if v is not None}))
            if st not in (200, 201):
                sys.exit(f'Error creando plan {nombre} ({st}): {d}')
            plan_id[nombre] = d['id']
            print(f'Plan creado: {nombre}')
        else:
            plan_id[nombre] = f'(nuevo:{nombre})'
            print(f'Plan se crearía: {nombre}')

    # 2) Alumnos con plan activo
    st, usuarios = api.call('GET', '/users?role=MEMBER,COACH,ADMIN')
    if st != 200:
        sys.exit(f'No pude leer los usuarios ({st}): {usuarios}')
    correos_existentes = {u['email'].lower() for u in usuarios}

    csv_file = writer = None
    if a.apply:
        nuevo = not os.path.exists(CSV_PASSWORDS)
        fd = os.open(CSV_PASSWORDS, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)  # solo tú puedes leerlo
        csv_file = os.fdopen(fd, 'a', newline='', encoding='utf-8')
        writer = csv.writer(csv_file)
        if nuevo:
            writer.writerow(['nombre', 'correo', 'telefono', 'contrasena_temporal'])

    cont = dict(creados=0, ya_existian=0, excluidos=0, sin_plan_activo=0, con_membresia=0)
    revisar = []
    for n, r in filas:
        nombre, rut, correo, nac, tel, plan, inicio, termino = r[0], r[1], str(r[2]).strip().lower(), r[3], r[4], str(r[5]).strip(), r[6], r[7]
        if correo in EXCLUIR:
            cont['excluidos'] += 1
            continue
        if plan == '-':
            cont['sin_plan_activo'] += 1
            continue
        if correo in correos_existentes:
            cont['ya_existian'] += 1
            continue

        body = dict(name=str(nombre).strip(), email=correo, role='MEMBER', source='presencial')
        rut_n, rut_malo = normaliza_rut(rut)
        if rut_n:
            body['rut'] = rut_n
        elif rut_malo:
            revisar.append(f'fila {n}: {nombre} — RUT inválido, se carga sin RUT')
        t = normaliza_tel(tel)
        if t:
            body['phone'] = t
        try:
            body['birthDate'] = fecha(nac).strftime('%Y-%m-%d')
        except Exception:
            revisar.append(f'fila {n}: {nombre} — fecha de nacimiento ilegible, se carga sin ella')

        # ¿Se le puede asignar su plan?
        asignar = None
        if plan not in PLANES:
            revisar.append(f'fila {n}: {nombre} — plan "{plan}" no está en la lista: se crea sin plan')
        else:
            try:
                dur = (fecha(termino) - fecha(inicio)).days
                if abs(dur - PLANES[plan]['durationDays']) > 1:
                    revisar.append(f'fila {n}: {nombre} — "{plan}" dura {dur} días en el Excel y el plan dura {PLANES[plan]["durationDays"]}: se crea sin plan')
                else:
                    asignar = fecha(inicio).strftime('%Y-%m-%d')
            except Exception:
                revisar.append(f'fila {n}: {nombre} — fechas del plan ilegibles: se crea sin plan')

        if a.apply:
            st, d = api.call('POST', '/users?sendWelcome=false', body)
            if st != 201:
                revisar.append(f'fila {n}: {nombre} — NO se pudo crear ({st}): {d}')
                continue
            # Contraseña temporal propia (sin correo); el sistema obliga a cambiarla al entrar
            pwd = password_temporal()
            st3, d3 = api.call('POST', f"/users/{d['id']}/reset-password", {'newPassword': pwd})
            if st3 == 200:
                writer.writerow([body['name'], correo, body.get('phone', ''), pwd])
                csv_file.flush()
            else:
                revisar.append(f'fila {n}: {nombre} — creado, pero NO se pudo fijar su contraseña temporal ({st3}): {d3}')
            if asignar:
                st2, d2 = api.call('POST', '/memberships', dict(userId=d['id'], planId=plan_id[plan], startsAt=asignar))
                if st2 not in (200, 201):
                    revisar.append(f'fila {n}: {nombre} — creado, pero NO se asignó el plan ({st2}): {d2}')
                else:
                    cont['con_membresia'] += 1
            time.sleep(0.15)
        elif asignar:
            cont['con_membresia'] += 1
        cont['creados'] += 1

    if csv_file:
        csv_file.close()
    print('\n== Resumen ==')
    print(f"  Alumnos {'creados' if a.apply else 'a crear'}: {cont['creados']} (con plan asignado: {cont['con_membresia']})")
    print(f"  Ya existían en OKIRO (se omiten): {cont['ya_existian']}")
    print(f"  Cuentas excluidas (pruebas/administradora): {cont['excluidos']}")
    print(f"  Sin plan activo (no se cargan): {cont['sin_plan_activo']}")
    if revisar:
        print(f'\n== A revisar ({len(revisar)}) ==')
        for x in revisar:
            print('  -', x)
    if a.apply:
        print(f'\nContraseñas temporales en: {os.path.abspath(CSV_PASSWORDS)}')
        print('Mándaselas a cada alumno (nombre, correo y contraseña) y luego borra ese archivo.')
    if not a.apply:
        print('\nNo se escribió nada. Si todo se ve bien, repite el comando agregando --apply.')


if __name__ == '__main__':
    main()
