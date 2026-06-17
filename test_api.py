import urllib.request
import json

req = urllib.request.Request(
    'http://127.0.0.1:8000/api/chat',
    data=json.dumps({"message": "What does Critical severity mean?"}).encode('utf-8'),
    headers={'Content-Type': 'application/json'},
    method='POST'
)

try:
    with urllib.request.urlopen(req) as response:
        print(response.read().decode('utf-8'))
except urllib.error.HTTPError as e:
    print(f"HTTPError: {e.code}")
    print(e.read().decode('utf-8'))
except Exception as e:
    print(f"Error: {e}")
