from flask import Flask, request, jsonify
app = Flask(__name__)

@app.route('/api/v2/daliuren/paipan', methods=['POST'])
def paipan():
    data = request.get_json() or {}
    dayGz = data.get('dayGz','甲子')
    jiang = data.get('jiang','寅')
    shi = data.get('shi','戌')
    # minimal mock response
    resp = {
        'siZhu': {'day': dayGz},
        'tianDiPan': [ ['甲','乙','丙','丁'], ['戊','己','庚','辛'] ],
        'siKe': ['上1','上2','上3','上4'],
        'sanChuan': ['甲','乙','丙'],
        'meta': {'d':  (ord(jiang[0]) + ord(shi[0])) % 12}
    }
    return jsonify(resp), 200

@app.route('/api/v2/daliuren/config', methods=['GET'])
def config():
    return jsonify({'enabled': True, 'configs': [{'skillName':'daliuren-skill','agentName':'daliuren-agent'}]})

@app.route('/api/v2/daliuren/validate', methods=['POST'])
def validate():
    return jsonify({'status':'ok','details':{'checks':[]}})

if __name__ == '__main__':
    app.run(port=5002)
