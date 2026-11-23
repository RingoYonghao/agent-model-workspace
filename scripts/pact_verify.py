import sys
import json

# minimal pact verify placeholder
def verify(pact_file):
    try:
        with open(pact_file, 'r', encoding='utf-8') as f:
            pact=json.load(f)
        print('Pact loaded:', pact.get('consumer',{}).get('name'))
        return 0
    except Exception as e:
        print('Pact verify failed', e)
        return 1

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print('Usage: pact_verify.py pact-file')
        sys.exit(2)
    sys.exit(verify(sys.argv[1]))
