"""Local quiz server. Run on the host computer only."""
import asyncio
import ipaddress
import json
import socket
import webbrowser
from pathlib import Path
from aiohttp import web, WSMsgType

ROOT = Path(__file__).resolve().parent
PORT = 8765
addresses = list(dict.fromkeys(ip for ip in socket.gethostbyname_ex(socket.gethostname())[2]
                               if ipaddress.ip_address(ip).is_private and not ip.startswith(('127.', '169.254.'))))
try:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect(('192.0.2.1', 9))  # routing lookup only
        preferred = probe.getsockname()[0]
        if ipaddress.ip_address(preferred).is_private:
            addresses = [preferred] + [ip for ip in addresses if ip != preferred]
except OSError:
    pass
if not addresses:
    raise SystemExit('Подключите компьютер к локальной сети и повторите запуск.')
hosts = {f'{ip}:{PORT}' for ip in ['127.0.0.1', *addresses]}
rooms = {}


@web.middleware
async def check_host(request, handler):
    if request.host not in hosts:
        raise web.HTTPForbidden()
    return await handler(request)


async def index(request):
    if request.remote != '127.0.0.1' and request.query.get('buzzer') != '1':
        return web.Response(text='Отсканируйте QR-код команды у ведущего.')
    html = (ROOT / 'index.html').read_text(encoding='utf-8')
    config = json.dumps(f'http://{addresses[0]}:{PORT}/')
    html = html.replace('<script src="vendor/peer.min.js"></script>',
                        f'<script>window.quizLAN={config}</script>')
    html = html.replace('<script src="js/mqtt.min.js"></script>', '<script src="js/lan.js"></script>')
    return web.Response(text=html, content_type='text/html', headers={'Cache-Control': 'no-store'})


async def stream(request):
    if request.headers.get('Origin') != 'http://' + request.host:
        raise web.HTTPForbidden()
    ws = web.WebSocketResponse(heartbeat=5, max_msg_size=1024*1024)
    await ws.prepare(request)
    group = None
    leader = False
    try:
        first = await ws.receive_json(timeout=5)
        code = first['room']
        if not isinstance(code, str) or len(code) != 6:
            return ws
        leader = request.remote == '127.0.0.1' and 'keys' in first
        if leader:
            keys = first['keys']
            group = (ws, keys, {})
            old = rooms.get(code)
            rooms[code] = group
            if old:
                asyncio.create_task(old[0].close())
        else:
            group = rooms.get(code)
            idx = first['idx']
            if not group or type(idx) is not int or not 0 <= idx < len(group[1]) or first['key'] != group[1][idx]:
                return ws
            group[2][ws] = idx
        await ws.send_json({'ready': True})
        async for packet in ws:
            if packet.type != WSMsgType.TEXT or rooms.get(code) is not group:
                break
            msg = json.loads(packet.data)
            if leader:
                recipients = [client for client, team in group[2].items() if team == msg['idx']]
                await asyncio.gather(*(client.send_str(packet.data) for client in recipients), return_exceptions=True)
            elif isinstance(msg, dict) and len(packet.data) <= 8192:
                await group[0].send_json({'idx': idx, 'body': msg})
    except (TimeoutError, asyncio.TimeoutError, ConnectionError, ValueError, KeyError, TypeError):
        pass
    finally:
        if group and leader:
            if rooms.get(code) is group:
                del rooms[code]
            await asyncio.gather(*(client.close() for client in list(group[2])), return_exceptions=True)
        elif group:
            group[2].pop(ws, None)
        await ws.close()
    return ws


async def launch(app):
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    await web.TCPSite(runner, '127.0.0.1', PORT).start()
    for ip in addresses.copy():
        try:
            await web.TCPSite(runner, ip, PORT).start()
        except OSError:
            addresses.remove(ip)
            hosts.discard(f'{ip}:{PORT}')
    if not addresses:
        raise SystemExit('Нет доступного адреса локальной сети. Проверьте Wi-Fi и порт 8765.')
    url = f'http://127.0.0.1:{PORT}/'
    print('Ведущий:', url, '\nАдреса для QR:', *(f'http://{ip}:{PORT}/' for ip in addresses), flush=True)
    webbrowser.open(url)
    await asyncio.Event().wait()


if __name__ == '__main__':
    app = web.Application(middlewares=[check_host])
    app.router.add_get('/', index)
    app.router.add_get('/index.html', index)
    app.router.add_get('/wifi', stream)
    for folder in ('css', 'js', 'vendor', 'media'):
        app.router.add_static('/' + folder, ROOT / folder)
    try:
        asyncio.run(launch(app))
    except KeyboardInterrupt:
        pass
