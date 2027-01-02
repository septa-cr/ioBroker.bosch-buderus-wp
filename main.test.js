'use strict';

/**
 * Tests for the helper functions and the conversion of the API values in main.js.
 * The tests run without ioBroker and without a device: the adapter core (@iobroker/adapter-core) is replaced by a
 * simple stand-in, no connections are made.
 */

const { expect } = require('chai');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

const names = require('./lib/names.json');
const ioPackage = require('./io-package.json');
const packageJson = require('./package.json');

const LANGUAGES = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

/** Stand-in for @iobroker/adapter-core: only what the constructor of the adapter needs */
class FakeAdapter extends EventEmitter {
	constructor() {
		super();
		this.namespace = 'bosch-buderus-wp.0';
		this.common = { version: '9.9.9' };
		this.log = { debug() {}, info() {}, warn() {}, error() {} };
	}
}

/**
 * Loads main.js with the stand-in instead of the real adapter core.
 *
 * @returns {any} What main.js exports (factory for the adapter plus helpers)
 */
function loadMain() {
	const mainPath = require.resolve('./main.js');
	delete require.cache[mainPath];
	// @ts-expect-error _load is not in the types, it is used here on purpose for the stand-in
	const originalLoad = Module._load;
	// @ts-expect-error see above
	Module._load = function (request, ...rest) {
		if (request === '@iobroker/adapter-core') {
			return { Adapter: FakeAdapter };
		}
		return originalLoad.call(this, request, ...rest);
	};
	try {
		return require(mainPath);
	} finally {
		// @ts-expect-error see above
		Module._load = originalLoad;
	}
}

const createAdapter = loadMain();
const h = createAdapter.helpers;

describe('Hilfsfunktionen', () => {
	describe('formatDate', () => {
		it('gibt JJJJ-MM-TT mit führenden Nullen zurück', () => {
			expect(h.formatDate(new Date(2026, 0, 5))).to.equal('2026-01-05');
			expect(h.formatDate(new Date(2026, 10, 26))).to.equal('2026-11-26');
		});
	});

	describe('isSlowPath', () => {
		it('erkennt Verlaufsdaten und die WLAN-Liste', () => {
			expect(h.isSlowPath('/recordings/heatSources/hs1/actualPower')).to.equal(true);
			expect(h.isSlowPath('/gateway/wifi/apList')).to.equal(true);
		});
		it('lässt normale Pfade im Minutentakt', () => {
			expect(h.isSlowPath('/system/appliance/temperature')).to.equal(false);
			expect(h.isSlowPath('/gateway/wifi/pairingStatus')).to.equal(false);
		});
	});

	describe('normalizeUnit', () => {
		it('wandelt Einheiten der API in die Schreibweise von ioBroker um', () => {
			expect(h.normalizeUnit('C')).to.equal('°C');
			expect(h.normalizeUnit('mins')).to.equal('min');
			expect(h.normalizeUnit('db')).to.equal('dB');
		});
		it('entfernt die Einheit bei Datumsteilen (leerer Text)', () => {
			expect(h.normalizeUnit('day')).to.equal('');
			expect(h.normalizeUnit('month')).to.equal('');
			expect(h.normalizeUnit('year')).to.equal('');
		});
		it('lässt andere Einheiten unverändert', () => {
			expect(h.normalizeUnit('kWh')).to.equal('kWh');
			expect(h.normalizeUnit(undefined)).to.equal(undefined);
		});
	});

	describe('numberRole', () => {
		it('wählt die Rolle nach der Einheit', () => {
			expect(h.numberRole('°C', '/x')).to.equal('value.temperature');
			expect(h.numberRole('kWh', '/x')).to.equal('value.energy');
			expect(h.numberRole('W', '/x')).to.equal('value.power');
			expect(h.numberRole('bar', '/x')).to.equal('value');
		});
		it('erkennt Luftfeuchtigkeit nur bei Prozent und passendem Pfad', () => {
			expect(h.numberRole('%', '/heatingCircuits/hc1/actualHumidity')).to.equal('value.humidity');
			expect(h.numberRole('%', '/heatSources/hs1/actualModulation')).to.equal('value');
		});
	});

	describe('toId', () => {
		it('bildet aus dem API-Pfad die Datenpunkt-ID', () => {
			expect(h.toId('/heatSources/hs1/actualPower')).to.equal('heatSources.hs1.actualPower');
		});
		it('ersetzt unzulässige Zeichen durch Unterstriche', () => {
			expect(h.toId('/signals/A B')).to.equal('signals.A_B');
		});
	});

	describe('valueKey', () => {
		it('ignoriert Groß-/Kleinschreibung, Unterstriche und Sonderzeichen', () => {
			expect(h.valueKey('activeDHW')).to.equal(h.valueKey('activeDhw'));
			expect(h.valueKey('IUFH_240v')).to.equal('iufh240v');
			expect(h.valueKey('Not_Commissioned')).to.equal('notcommissioned');
		});
	});

	describe('allowedValues', () => {
		it('liefert die vom Gerät gemeldete Liste als Texte', () => {
			expect(h.allowedValues({ allowedValues: ['off', 1] })).to.deep.equal(['off', '1']);
		});
		it('liefert undefined, wenn es keine Liste gibt', () => {
			expect(h.allowedValues({})).to.equal(undefined);
			expect(h.allowedValues(undefined)).to.equal(undefined);
		});
	});
});

describe('Namen', () => {
	describe('nameFor', () => {
		it('findet feste Einträge', () => {
			expect(h.nameFor('/heatSources/flameStatus')).to.equal(names.paths['/heatSources/flameStatus']);
		});
		it('setzt bei Vorlagen die Nummer in allen Sprachen ein', () => {
			const result = h.nameFor('/heatingCircuits/hc2/pumpStatus');
			for (const lang of LANGUAGES) {
				expect(result[lang]).to.include('2');
				expect(result[lang]).to.not.include('{n}');
			}
			expect(result.en).to.equal('Heating circuit 2: Pump status');
		});
		it('gibt bei unbekannten Pfaden den Pfad selbst zurück', () => {
			expect(h.nameFor('/gibt/es/nicht')).to.equal('/gibt/es/nicht');
		});
	});

	describe('folderName', () => {
		it('findet feste Ordnernamen', () => {
			expect(h.folderName('heatingCircuits').de).to.equal('Heizkreise');
		});
		it('füllt nummerierte Ordner', () => {
			expect(h.folderName('hc3').de).to.equal('Heizkreis 3');
			expect(h.folderName('HC1').de).to.equal('Heizkreis 1');
		});
		it('gibt unbekannte Ordner unverändert zurück', () => {
			expect(h.folderName('irgendwas')).to.equal('irgendwas');
		});
	});

	describe('fieldName', () => {
		it('übersetzt bekannte Feldnamen und überspringt value/values', () => {
			const result = h.fieldName('values.0.moduleId');
			expect(result.en).to.equal('[0] Module ID');
		});
		it('gibt den Pfad zurück, wenn kein Teil bekannt ist', () => {
			expect(h.fieldName('foo.bar')).to.equal('foo.bar');
		});
	});

	describe('PC0 und PC1', () => {
		it('heißen Primärkreispumpe und Heizkreispumpe', () => {
			expect(h.nameFor('/signals/SRC.CUHP.PC0ConnectedToLIN').de).to.include('Primärkreispumpe (PC0)');
			expect(h.nameFor('/signals/SRC.CUHP.PC1ConnectedToLIN').de).to.include('Heizkreispumpe (PC1)');
		});
	});
});

describe('statesFor (Werteliste mit Texten)', () => {
	it('liefert Texte für die vom Gerät gemeldeten Werte', () => {
		const states = h.statesFor('/heatSources/hs1/refrigerant/status', ['idle', 'heating', 'defrost']);
		expect(Object.keys(states)).to.deep.equal(['idle', 'heating', 'defrost']);
		expect(states.heating).to.equal(names.stateTexts.heating);
	});

	it('findet Werte auch bei abweichender Schreibweise des Geräts und behält dessen Schreibweise', () => {
		const states = h.statesFor('/heatSources/emStatus', ['notConnected', 'activeDhw']);
		expect(states.activeDhw).to.equal(names.stateTexts.activeDHW);
	});

	it('nutzt die Liste aus names.json, wenn das Gerät keine meldet', () => {
		const states = h.statesFor('/heatSources/hs1/refrigerant/status');
		expect(typeof states).to.equal('object');
		expect(states.defrost).to.equal(names.stateTexts.defrost);
	});

	it('kennt die Werte, die Buderus-Geräte für den Kältekreis melden (off, dhw, pool, pool_heat)', () => {
		const device = ['off', 'heating', 'cooling', 'dhw', 'pool', 'pool_heat', 'defrost', 'alarm'];
		const states = h.statesFor('/heatSources/hs1/refrigerant/status', device);
		expect(Object.keys(states)).to.deep.equal(device);
		expect(states.dhw).to.equal(names.stateTexts.dhw);
		// without a list from the device, the values come from names.json
		const fallback = h.statesFor('/heatSources/hs1/refrigerant/status');
		for (const value of ['off', 'dhw', 'pool', 'pool_heat']) {
			expect(fallback[value], value).to.equal(names.stateTexts[value]);
		}
	});

	it('findet Pfade mit Nummer über die Vorlage', () => {
		expect(typeof h.statesFor('/heatSources/hs3/refrigerant/status')).to.equal('object');
	});

	it('lässt Werte ohne Text weg', () => {
		const states = h.statesFor('/heatSources/hs1/refrigerant/status', ['heating', 'gibtEsNicht']);
		expect(Object.keys(states)).to.deep.equal(['heating']);
	});

	it('gibt undefined zurück, wenn kein Wert einen Text hat', () => {
		expect(h.statesFor('/heatSources/hs1/refrigerant/status', ['gibtEsNicht'])).to.equal(undefined);
	});

	it('gibt für Pfade ohne feste Werte undefined zurück (auch reine Ein/Aus-Werte)', () => {
		expect(h.statesFor('/gibt/es/nicht', ['a', 'b'])).to.equal(undefined);
		expect(h.statesFor('/heatSources/flameStatus', ['off', 'on'])).to.equal(undefined);
	});
});

describe('flatten', () => {
	it('zerlegt Objekte und Listen in einzelne Werte', () => {
		/** @type {[string, any][]} */
		const out = [];
		h.flatten({ a: 1, b: { c: 'x' }, d: [{ e: true }, { e: false }] }, '', out);
		expect(out).to.deep.equal([
			['a', 1],
			['b.c', 'x'],
			['d.0.e', true],
			['d.1.e', false],
		]);
	});

	it('legt Listen einfacher Werte als Text ab', () => {
		const out = [];
		h.flatten({ modes: ['ch', 'dhw'] }, '', out);
		expect(out).to.deep.equal([['modes', '["ch","dhw"]']]);
	});

	it('überspringt leere Listen, null und die Zusatzfelder der API', () => {
		const out = [];
		h.flatten(
			{ id: '/x', type: 'stringValue', writeable: 0, uri: 'u', empty: [], nothing: null, keep: 1 },
			'',
			out,
		);
		expect(out).to.deep.equal([['keep', 1]]);
	});

	it('ersetzt unzulässige Zeichen in Schlüsseln', () => {
		const out = [];
		h.flatten({ 'a b': 1 }, '', out);
		expect(out).to.deep.equal([['a_b', 1]]);
	});
});

describe('extractSeries', () => {
	const response = {
		values: [
			{
				sampleRate: 'P1D',
				startTime: '2026-11-29T00:00:00',
				recording: [
					{ y: 20, c: 4 },
					{ y: 0, c: 0 },
				],
			},
			{ sampleRate: 'P1M', startTime: '2026-11-01T00:00:00', recording: [{ y: 100, c: 10 }] },
		],
	};

	it('bildet Tage mit Datum, auch über einen Monatswechsel', () => {
		const series = h.extractSeries(response, 'P1D', false);
		expect(series).to.deep.equal([
			{ date: '2026-11-29', value: 20, samples: 4 },
			{ date: '2026-11-30', value: 0, samples: 0 },
		]);
	});

	it('bildet Monate', () => {
		expect(h.extractSeries(response, 'P1M', false)).to.deep.equal([{ date: '2026-11', value: 100, samples: 10 }]);
	});

	it('bildet den Durchschnitt und gibt bei 0 Messungen null zurück', () => {
		const series = h.extractSeries(response, 'P1D', true);
		expect(series[0].value).to.equal(5);
		expect(series[1].value).to.equal(null);
	});

	it('liefert bei unbrauchbarer Antwort eine leere Liste', () => {
		expect(h.extractSeries({}, 'P1D', false)).to.deep.equal([]);
		expect(h.extractSeries(undefined, 'P1D', false)).to.deep.equal([]);
	});
});

describe('convertValue', () => {
	const adapter = createAdapter();

	it('übernimmt einen normalen Messwert mit Einheit', () => {
		const result = adapter.convertValue({
			type: 'floatValue',
			value: 21.5,
			unitOfMeasure: 'C',
			state: [{ open: -32768, short: 32767 }],
		});
		expect(result).to.deep.equal({ val: 21.5, type: 'number', unit: '°C' });
	});

	it('macht aus Sonderwerten (Fühlerfehler) bei Messwerten null', () => {
		const data = { type: 'floatValue', unitOfMeasure: 'C', state: [{ open: -32768, short: 32767 }] };
		expect(adapter.convertValue({ ...data, value: -32768 }).val).to.equal(null);
		expect(adapter.convertValue({ ...data, value: 32767 }).val).to.equal(null);
	});

	it('akzeptiert die Liste state auch als einfaches Objekt', () => {
		const data = { type: 'integerValue', unitOfMeasure: 'l/h', state: { LOW_FLOW: 65535 } };
		expect(adapter.convertValue({ ...data, value: 65535 }).val).to.equal(null);
		expect(adapter.convertValue({ ...data, value: 800 }).val).to.equal(800);
	});

	it('behält bei Zahlen ohne Einheit den Wert und liefert die Zustandstexte', () => {
		const result = adapter.convertValue({
			type: 'integerValue',
			value: 6,
			state: [{ Not_Commissioned: 6, Commissioned: 0 }],
		});
		expect(result.val).to.equal(6);
		expect(result.type).to.equal('number');
		expect(result.states).to.deep.equal({ 6: 'Not_Commissioned', 0: 'Commissioned' });
	});

	it('behält bei Zustandslisten mit mehr als zwei Zuständen die Zahl (HeatUpActive: FALSE, HEAT, POSTHEAT)', () => {
		const result = adapter.convertValue({
			type: 'integerValue',
			value: 1,
			state: [{ FALSE: 0, HEAT: 1, POSTHEAT: 2 }],
		});
		expect(result.val).to.equal(1);
		expect(result.type).to.equal('number');
		expect(result.states).to.deep.equal({ 0: 'FALSE', 1: 'HEAT', 2: 'POSTHEAT' });
	});

	it('wandelt "true" und "false" in Wahrheitswerte', () => {
		expect(adapter.convertValue({ type: 'stringValue', value: 'true' })).to.deep.equal({
			val: true,
			type: 'boolean',
		});
		expect(adapter.convertValue({ type: 'stringValue', value: 'false' })).to.deep.equal({
			val: false,
			type: 'boolean',
		});
	});

	it('legt Texte als Text ab', () => {
		expect(adapter.convertValue({ type: 'stringValue', value: 'heating' })).to.deep.equal({
			val: 'heating',
			type: 'string',
		});
	});

	it('legt Antworten ohne einfachen Wert als JSON ab, ohne id und writeable', () => {
		const result = adapter.convertValue({ id: '/x', writeable: 0, type: 'arrayData', values: ['a'] });
		expect(result.type).to.equal('string');
		expect(JSON.parse(String(result.val))).to.deep.equal({ type: 'arrayData', values: ['a'] });
	});

	it('legt Objekte als JSON ab', () => {
		const result = adapter.convertValue({ type: 'stringValue', value: { a: 1 } });
		expect(result).to.deep.equal({ val: '{"a":1}', type: 'string' });
	});
});

describe('Berechnete Werte (COP)', () => {
	describe('calcCop', () => {
		it('teilt die erzeugte Wärme durch den Stromverbrauch und rundet auf zwei Stellen', () => {
			expect(h.calcCop(17081.34, 4504.81)).to.equal(3.79);
			expect(h.calcCop(3100.74, 989.56)).to.equal(3.13);
		});

		it('liefert null, wenn kein Strom verbraucht wurde oder ein Wert fehlt', () => {
			expect(h.calcCop(10, 0)).to.equal(null);
			expect(h.calcCop(0, 0)).to.equal(null);
			expect(h.calcCop(null, 5)).to.equal(null);
			expect(h.calcCop(5, null)).to.equal(null);
			expect(h.calcCop(undefined, undefined)).to.equal(null);
		});

		it('liefert null bei negativen Wärmemengen, aber 0 bei Wärme 0 mit Stromverbrauch', () => {
			expect(h.calcCop(-1, 5)).to.equal(null);
			expect(h.calcCop(0, 5)).to.equal(0);
		});
	});

	describe('seriesValue', () => {
		const series = [
			{ date: '2026-11-10', value: 12.5 },
			{ date: '2026-11-11', value: null },
		];

		it('findet den Wert zu einem Datum', () => {
			expect(h.seriesValue(series, '2026-11-10')).to.equal(12.5);
		});

		it('liefert null bei fehlendem Datum, fehlendem Wert oder fehlender Reihe', () => {
			expect(h.seriesValue(series, '2026-11-12')).to.equal(null);
			expect(h.seriesValue(series, '2026-11-11')).to.equal(null);
			expect(h.seriesValue(undefined, '2026-11-10')).to.equal(null);
		});
	});

	describe('periodDates', () => {
		it('bestimmt heute, gestern, diesen und den vorigen Monat', () => {
			expect(h.periodDates(new Date(2026, 10, 14, 12))).to.deep.equal({
				today: '2026-11-14',
				yesterday: '2026-11-13',
				thisMonth: '2026-11',
				lastMonth: '2026-10',
			});
		});

		it('kommt mit Monats- und Jahreswechsel zurecht', () => {
			expect(h.periodDates(new Date(2026, 0, 1, 0, 30))).to.deep.equal({
				today: '2026-01-01',
				yesterday: '2025-12-31',
				thisMonth: '2026-01',
				lastMonth: '2025-12',
			});
			expect(h.periodDates(new Date(2026, 2, 1, 8)).yesterday).to.equal('2026-02-28');
		});
	});

	describe('writeEfficiency', () => {
		/**
		 * Adapter with history data and a record of the values written.
		 *
		 * @returns {{ adapter: any, written: Record<string, any>, names: Record<string, any> }} Adapter, values and names written
		 */
		function createCopAdapter() {
			const adapter = createAdapter();
			/** @type {Record<string, any>} */
			const written = {};
			/** @type {Record<string, any>} */
			const writtenNames = {};
			adapter.setValue = async (/** @type {string} */ id, /** @type {any} */ name, /** @type {any} */ val) => {
				written[id] = val;
				writtenNames[id] = name;
			};
			const d = h.periodDates(new Date());
			/**
			 * @param {number} day - Daily value for today and yesterday
			 * @param {number} month - Monthly value for this month and last month
			 * @returns {{ daily: any[], monthly: any[] }} Series
			 */
			const series = (day, month) => ({
				daily: [
					{ date: d.yesterday, value: day },
					{ date: d.today, value: day },
				],
				monthly: [
					{ date: d.lastMonth, value: month },
					{ date: d.thisMonth, value: month },
				],
			});
			const base = '/recordings/heatSources/emon';
			adapter.series.set(`${base}/ch/outputProduced`, series(100, 3000));
			adapter.series.set(`${base}/ch/compressor`, series(25, 600));
			adapter.series.set(`${base}/ch/eheater`, series(0, 0));
			adapter.series.set(`${base}/dhw/outputProduced`, series(12, 300));
			adapter.series.set(`${base}/dhw/compressor`, series(4, 100));
			adapter.series.set(`${base}/dhw/eheater`, series(0, 0));
			adapter.series.set(`${base}/total/outputProduced`, series(112, 3300));
			adapter.series.set(`${base}/total/compressor`, series(29, 700));
			adapter.series.set(`${base}/total/eheater`, series(0, 0));
			adapter.counters.set('heatSources.emon.totalConsumption.outputProduced', 20182.08);
			adapter.counters.set('heatSources.emon.totalConsumption.compressor', 5490.28);
			adapter.counters.set('heatSources.emon.totalConsumption.eheater', 4.11);
			return { adapter, written, names: writtenNames };
		}

		it('schreibt für Heizen, Warmwasser und gesamt je vier Zeiträume', async () => {
			const { adapter, written } = createCopAdapter();
			await adapter.writeEfficiency();
			for (const area of ['heating', 'dhw', 'total']) {
				for (const period of ['today', 'yesterday', 'thisMonth', 'lastMonth']) {
					expect(`calculated.cop.${area}.${period}` in written, `${area}.${period}`).to.equal(true);
				}
			}
			expect(written['calculated.cop.heating.today']).to.equal(4);
			expect(written['calculated.cop.heating.yesterday']).to.equal(4);
			expect(written['calculated.cop.heating.thisMonth']).to.equal(5);
			expect(written['calculated.cop.heating.lastMonth']).to.equal(5);
			expect(written['calculated.cop.dhw.today']).to.equal(3);
			expect(written['calculated.cop.dhw.lastMonth']).to.equal(3);
			expect(written['calculated.cop.total.today']).to.equal(3.86);
		});

		it('schreibt den COP seit Beginn aus den Gesamtzählern (Verdichter plus Heizstab)', async () => {
			const { adapter, written } = createCopAdapter();
			await adapter.writeEfficiency();
			expect(written['calculated.cop.total.sinceStart']).to.equal(3.67);
		});

		it('gibt den Datenpunkten Namen in allen Sprachen', async () => {
			const { adapter, names: writtenNames } = createCopAdapter();
			await adapter.writeEfficiency();
			expect(writtenNames['calculated.cop.heating.today'].de).to.equal('COP Heizen – heute');
			expect(writtenNames['calculated.cop.dhw.lastMonth'].de).to.equal('COP Warmwasser – Vormonat');
			expect(writtenNames['calculated.cop.total.sinceStart'].en).to.equal('COP total – since start');
			expect(Object.keys(writtenNames['calculated.cop.total.yesterday']).sort()).to.deep.equal(
				[...LANGUAGES].sort(),
			);
		});

		it('zeichnet null, wenn in einem Zeitraum kein Strom verbraucht wurde', async () => {
			const { adapter, written } = createCopAdapter();
			const base = '/recordings/heatSources/emon/dhw';
			const d = h.periodDates(new Date());
			adapter.series.set(`${base}/compressor`, { daily: [{ date: d.today, value: 0 }], monthly: [] });
			await adapter.writeEfficiency();
			expect(written['calculated.cop.dhw.today']).to.equal(null);
			expect(written['calculated.cop.dhw.yesterday']).to.equal(null);
		});

		it('legt nichts an, wenn es die Verlaufsdaten bei der Anlage nicht gibt', async () => {
			const adapter = createAdapter();
			/** @type {string[]} */
			const written = [];
			adapter.setValue = async (/** @type {string} */ id) => {
				written.push(id);
			};
			await adapter.writeEfficiency();
			expect(written).to.deep.equal([]);
		});

		it('rechnet ohne Heizstab-Verlauf weiter (Heizstab zählt dann als 0)', async () => {
			const { adapter, written } = createCopAdapter();
			adapter.series.delete('/recordings/heatSources/emon/ch/eheater');
			await adapter.writeEfficiency();
			expect(written['calculated.cop.heating.today']).to.equal(4);
		});
	});
});

describe('Anlagenschema', () => {
	describe('deriveMode', () => {
		it('ordnet die bekannten Status dem Zustand des Schemas zu', () => {
			expect(h.deriveMode('heating')).to.equal('heating');
			expect(h.deriveMode('dhw')).to.equal('dhw');
			expect(h.deriveMode('defrost')).to.equal('defrost');
			expect(h.deriveMode('passive_defrost')).to.equal('passiveDefrost');
			expect(h.deriveMode('pool_heat')).to.equal('pool');
			expect(h.deriveMode('shutoff')).to.equal('idle');
			expect(h.deriveMode('alarm')).to.equal('alarm');
		});

		it('meldet unbekannte und fehlende Werte als unknown', () => {
			expect(h.deriveMode('something_new')).to.equal('unknown');
			expect(h.deriveMode('toString')).to.equal('unknown');
			expect(h.deriveMode(undefined)).to.equal('unknown');
			expect(h.deriveMode(null)).to.equal('unknown');
			expect(h.deriveMode(5)).to.equal('unknown');
		});

		it('kennt alle Werte der Werteliste des Status des Kältekreises', () => {
			for (const status of names.stateValues['/heatSources/hs{n}/refrigerant/status']) {
				expect(h.deriveMode(status), status).to.not.equal('unknown');
			}
		});
	});

	describe('buildSchemaData', () => {
		it('liefert den Zustand und alle Werte, fehlende Werte sind null', () => {
			const latest = new Map();
			latest.set('heatSources.hs1.refrigerant.status', 'dhw');
			latest.set(h.SCHEMA_VALUES.tc0, 57.5);
			latest.set(h.SCHEMA_VALUES.dhwValve, true);
			const data = h.buildSchemaData(latest);
			expect(data.v).to.equal(1);
			expect(data.mode).to.equal('dhw');
			expect(data.status).to.equal('dhw');
			expect(data.values.tc0).to.equal(57.5);
			expect(data.values.dhwValve).to.equal(true);
			expect(data.values.tw1).to.equal(null);
			expect(Object.keys(data.values)).to.deep.equal(Object.keys(h.SCHEMA_VALUES));
		});

		it('ordnet T0 dem Heizungsvorlauf und TC1 dem Vorlauf der Wärmepumpe zu (wie in den Namen der Datenpunkte)', () => {
			expect(h.SCHEMA_VALUES.t0).to.equal('heatSources.actualSupplyTemperature');
			expect(h.SCHEMA_VALUES.tc1).to.equal('signals.SRC.IntFlowTemp');
			expect(names.paths['/heatSources/actualSupplyTemperature'].en).to.include('(T0)');
			expect(names.paths['/signals/SRC.IntFlowTemp'].en).to.include('(TC1)');
		});

		it('liefert die Solltemperaturen für die Heizkörper-Karte', () => {
			expect(h.SCHEMA_VALUES.flowSetpoint).to.equal('heatSources.currentSupplySetpoint');
			expect(h.SCHEMA_VALUES.roomSetpoint).to.equal('heatingCircuits.hc1.currentRoomSetpoint');
			expect(h.SCHEMA_VALUES.systemPressure).to.equal('heatSources.systemPressure');
			expect(h.SCHEMA_VALUES.ta4).to.equal('signals.SRC.CUHP.HP1.DripPanTemp');
			expect(h.SCHEMA_VALUES.tr1).to.equal('heatSources.hs1.refrigerant.compressorTemp');
			expect(h.SCHEMA_VALUES.pumpSpeedPc0).to.equal('heatSources.hs1.refrigerant.heatCarrierPumpSpeed');
			expect(h.SCHEMA_VALUES.roomTemp).to.equal('heatingCircuits.hc1.roomtemperature');
			expect(h.SCHEMA_VALUES.humidity).to.equal('heatingCircuits.hc1.actualHumidity');
			expect(h.SCHEMA_VALUES.dewPoint).to.equal('signals.SC.HC1.DewPointTemperature');
			expect(h.SCHEMA_VALUES.dhwSetpoint).to.equal('dhwCircuits.dhw1.currentSetpoint');
			expect(h.SCHEMA_VALUES.dhwHeatUp).to.equal('signals.SRC.IntDHW.HeatUpActive');
			expect(h.SCHEMA_VALUES.heaterStatus).to.equal('heatSources.Source.eHeater.status');
			expect(h.SCHEMA_VALUES.heaterPower).to.equal('heatSources.eHeater.powerElecActual');
			const latest = new Map([
				[h.SCHEMA_VALUES.flowSetpoint, 47],
				[h.SCHEMA_VALUES.roomSetpoint, 21.5],
			]);
			const data = h.buildSchemaData(latest);
			expect(data.values.flowSetpoint).to.equal(47);
			expect(data.values.roomSetpoint).to.equal(21.5);
		});

		it('die Seite im Ordner www kennt jeden Wert der Schemadaten', () => {
			const page = fs.readFileSync(path.join(__dirname, 'www', 'index.html'), 'utf8');
			for (const key of Object.keys(h.SCHEMA_VALUES)) {
				expect(page, key).to.include(`'${key}'`);
			}
		});

		it('gibt das gewählte Erscheinungsbild weiter und nimmt bei unbekannten Werten automatisch', () => {
			expect(h.buildSchemaData(new Map(), 'dark').theme).to.equal('dark');
			expect(h.buildSchemaData(new Map(), 'light').theme).to.equal('light');
			expect(h.buildSchemaData(new Map(), 'auto').theme).to.equal('auto');
			expect(h.buildSchemaData(new Map(), 'violett').theme).to.equal('auto');
			expect(h.buildSchemaData(new Map()).theme).to.equal('auto');
			expect(h.buildSchemaData(new Map()).animation).to.equal(true);
			expect(h.buildSchemaData(new Map(), 'auto', false).animation).to.equal(false);
			expect(h.buildSchemaData(new Map(), 'auto', true).animation).to.equal(true);
		});

		it('bildet die Adresse der Seite aus dem Web-Adapter und der IP-Adresse des Rechners', () => {
			const ifaces = {
				lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
				eth0: [
					{ address: 'fe80::1', family: 'IPv6', internal: false },
					{ address: '192.168.1.10', family: 'IPv4', internal: false },
				],
			};
			expect(h.buildDiagramUrl({ port: 8082, secure: false, bind: '0.0.0.0' }, ifaces, 0)).to.equal(
				'http://192.168.1.10:8082/bosch-buderus-wp/index.html?instance=0',
			);
			expect(h.buildDiagramUrl({ port: '8443', secure: true, bind: '10.0.0.5' }, ifaces, 1)).to.equal(
				'https://10.0.0.5:8443/bosch-buderus-wp/index.html?instance=1',
			);
		});

		it('liefert keine Adresse, wenn Port oder Rechneradresse fehlen oder unbrauchbar sind', () => {
			const ifaces = { eth0: [{ address: '192.168.1.10', family: 'IPv4', internal: false }] };
			expect(h.buildDiagramUrl(undefined, ifaces, 0)).to.equal(null);
			expect(h.buildDiagramUrl({ port: 0 }, ifaces, 0)).to.equal(null);
			expect(h.buildDiagramUrl({ port: 8082 }, undefined, 0)).to.equal(null);
			expect(
				h.buildDiagramUrl(
					{ port: 8082 },
					{ lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] },
					0,
				),
			).to.equal(null);
			expect(h.buildDiagramUrl({ port: 8082, bind: 'evil.example' }, {}, 0)).to.equal(null);
		});

		it('öffnet mit dem Zusatz charts.html die Diagrammseite, jede andere Angabe führt zum Anlagenschema', () => {
			const ifaces = { eth0: [{ address: '192.168.1.10', family: 'IPv4', internal: false }] };
			const web = { port: 8082, secure: false, bind: '0.0.0.0' };
			expect(h.buildDiagramUrl(web, ifaces, 0, 'charts.html')).to.equal(
				'http://192.168.1.10:8082/bosch-buderus-wp/charts.html?instance=0',
			);
			expect(h.buildDiagramUrl(web, ifaces, 0, 'energie.html')).to.equal(
				'http://192.168.1.10:8082/bosch-buderus-wp/energie.html?instance=0',
			);
			expect(h.buildDiagramUrl(web, ifaces, 0, 'index.html')).to.equal(
				'http://192.168.1.10:8082/bosch-buderus-wp/index.html?instance=0',
			);
			expect(h.buildDiagramUrl(web, ifaces, 0, '../../etc/passwd')).to.equal(
				'http://192.168.1.10:8082/bosch-buderus-wp/index.html?instance=0',
			);
		});

		it('baut die Daten für die Diagrammseite nur aus Diagrammen mit Datenpunkten', () => {
			const config = {
				chartsHistory: ' influxdb.0 ',
				chartsList: [
					{ title: ' Temperaturen ', type: 'line', period: '720' },
					{ title: 'Leer', type: 'bar', period: '60' },
					{ title: '', type: 'bar', period: '99' },
					{ title: 'Vier', type: 'unbekannt', period: '10' },
				],
				chartsSeries: [
					{ chart: '1', id: 'bosch-buderus-wp.0.a.b', name: '' },
					{ chart: '1', id: 'bosch-buderus-wp.0.c.d', name: 'Eigener Name' },
					{ chart: '1', id: '', name: 'ohne ID' },
					{ chart: '3', id: 'bosch-buderus-wp.0.e.f' },
					{ chart: '4', id: 'bosch-buderus-wp.0.g.h' },
					{ chart: '5', id: 'bosch-buderus-wp.0.nicht.dabei' },
				],
			};
			const infos = new Map([
				['bosch-buderus-wp.0.a.b', { name: 'Name aus dem Objekt', unit: '°C' }],
				['bosch-buderus-wp.0.c.d', { name: 'wird überschrieben', unit: '%' }],
			]);
			const data = h.buildChartsData(config, infos, 'dark');
			expect(data.v).to.equal(1);
			expect(data.theme).to.equal('dark');
			expect(data.history).to.equal('influxdb.0');
			// chart 2 has no data points and is left out
			expect(data.charts.map(c => c.n).join(',')).to.equal('1,3,4');
			expect(data.charts[0].title).to.equal('Temperaturen');
			expect(data.charts[0].type).to.equal('line');
			expect(data.charts[0].period).to.equal(720);
			expect(data.charts[0].series.length).to.equal(2);
			expect(data.charts[0].series[0].name).to.equal('Name aus dem Objekt');
			expect(data.charts[0].series[0].unit).to.equal('°C');
			expect(data.charts[0].series[1].name).to.equal('Eigener Name');
			expect(data.charts[0].series[1].unit).to.equal('%');
			// without object information the last part of the ID is the name and the unit is empty
			expect(data.charts[1].series[0].name).to.equal('f');
			expect(data.charts[1].series[0].unit).to.equal('');
			// unknown period and type fall back to the defaults
			expect(data.charts[1].period).to.equal(720);
			expect(data.charts[2].type).to.equal('line');
			expect(data.charts[2].period).to.equal(10);
		});

		it('nimmt höchstens fünf Datenpunkte je Diagramm, meldet weitere und liefert ohne Einstellungen keine Diagramme', () => {
			const chartsSeries = [];
			/** @type {Array<[number, number]>} */
			const reported = [];
			for (let i = 0; i < 6; i++) {
				chartsSeries.push({ chart: '1', id: `bosch-buderus-wp.0.x${i}` });
			}
			const data = h.buildChartsData(
				{ chartsHistory: 'history.0', chartsList: [{ title: 'A', type: 'line', period: '60' }], chartsSeries },
				new Map(),
				'auto',
				(chart, count) => reported.push([chart, count]),
			);
			expect(data.charts[0].series.length).to.equal(5);
			// the too many data points are reported once for the chart
			expect(reported).to.deep.equal([[1, 6]]);
			expect(h.buildChartsData({}, new Map(), 'auto').charts.length).to.equal(0);
			expect(h.buildChartsData(undefined, new Map(), 'auto').history).to.equal('');
		});

		it('ergänzt Nummer und Haken "aktiv" der Diagramme nur, wenn sie fehlen', () => {
			const rows = [
				{ title: 'A', type: 'line', period: '60' },
				{ title: 'B', type: 'bar', period: '720', active: false },
			];
			const fixed = h.completeChartRows(rows);
			expect(fixed.map(r => r.n)).to.deep.equal(['1', '2']);
			// missing ticks count as active, a tick that was switched off stays off
			expect(fixed.map(r => r.active)).to.deep.equal([true, false]);
			// the other settings stay as they are
			expect(fixed[1]).to.deep.equal({ title: 'B', type: 'bar', period: '720', active: false, n: '2' });
			// the given rows are not changed
			expect(rows[0].n).to.equal(undefined);
			expect(rows[0].active).to.equal(undefined);
			// nothing to do if both are there; a wrong number is corrected, a missing tick is added
			expect(h.completeChartRows(fixed)).to.equal(null);
			expect(
				h.completeChartRows([
					{ n: '1', active: true },
					{ n: '2', active: false },
				]),
			).to.equal(null);
			expect(
				h
					.completeChartRows([
						{ n: '2', active: true },
						{ n: '2', active: true },
					])
					.map(r => r.n),
			).to.deep.equal(['1', '2']);
			expect(h.completeChartRows([{ n: '1' }])[0].active).to.equal(true);
		});

		it('lässt Einstellungen ohne gültige Tabelle der Diagramme unverändert', () => {
			expect(h.completeChartRows(undefined)).to.equal(null);
			expect(h.completeChartRows('x')).to.equal(null);
			expect(h.completeChartRows([])).to.equal(null);
			// more rows than charts: not touched
			expect(h.completeChartRows([{}, {}, {}, {}, {}])).to.equal(null);
			// a row that is not an object gets an object with the number and the tick
			expect(h.completeChartRows([null])[0]).to.deep.equal({ n: '1', active: true });
		});

		it('zeigt abgeschaltete Diagramme nicht an und behält die Nummern der übrigen', () => {
			const chartsSeries = [
				{ chart: '1', id: 'bosch-buderus-wp.0.a' },
				{ chart: '2', id: 'bosch-buderus-wp.0.b' },
				{ chart: '3', id: 'bosch-buderus-wp.0.c' },
			];
			const data = h.buildChartsData(
				{
					chartsHistory: 'history.0',
					chartsList: [
						{ title: 'A', type: 'line', period: '60', active: true },
						{ title: 'B', type: 'line', period: '60', active: false },
						{ title: 'C', type: 'line', period: '60' },
					],
					chartsSeries,
				},
				new Map(),
				'auto',
			);
			// B is off, C has no tick (older settings) and counts as active; the data points keep their chart
			expect(data.charts.map(c => c.n)).to.deep.equal([1, 3]);
			expect(data.charts[1].series[0].id).to.equal('bosch-buderus-wp.0.c');
		});

		it('meldet ohne Status den Zustand unknown', () => {
			const data = h.buildSchemaData(new Map());
			expect(data.mode).to.equal('unknown');
			expect(data.status).to.equal(null);
		});

		it('erzeugt unabhängig von der Reihenfolge der Eingabe denselben Text', () => {
			const a = new Map([
				['heatSources.hs1.refrigerant.status', 'heating'],
				[h.SCHEMA_VALUES.t1, 5.2],
				[h.SCHEMA_VALUES.tc3, 30],
			]);
			const b = new Map([
				[h.SCHEMA_VALUES.tc3, 30],
				[h.SCHEMA_VALUES.t1, 5.2],
				['heatSources.hs1.refrigerant.status', 'heating'],
			]);
			expect(JSON.stringify(h.buildSchemaData(a))).to.equal(JSON.stringify(h.buildSchemaData(b)));
		});
	});

	describe('Datenpunkt calculated.schema', () => {
		/**
		 * Adapter that records what setValue receives.
		 *
		 * @param {boolean} enabled - Diagram switched on
		 * @returns {{ adapter: any, written: { id: string, name: any, val: any }[] }} Adapter and the values written
		 */
		function createSchemaAdapter(enabled) {
			const adapter = createAdapter();
			/** @type {{ id: string, name: any, val: any }[]} */
			const written = [];
			adapter.schemaEnabled = enabled;
			adapter.setValue = async (/** @type {string} */ id, /** @type {any} */ name, /** @type {any} */ val) => {
				written.push({ id, name, val });
			};
			return { adapter, written };
		}

		it('schreibt nichts, wenn das Schema ausgeschaltet ist', async () => {
			const { adapter, written } = createSchemaAdapter(false);
			await adapter.writeSchema();
			expect(written).to.deep.equal([]);
		});

		it('schreibt die Daten als JSON-Text mit Namen in allen Sprachen', async () => {
			const { adapter, written } = createSchemaAdapter(true);
			adapter.latest.set('heatSources.hs1.refrigerant.status', 'defrost');
			adapter.latest.set(h.SCHEMA_VALUES.tl2, 22);
			await adapter.writeSchema();
			expect(written.length).to.equal(1);
			expect(written[0].id).to.equal('calculated.schema');
			expect(Object.keys(written[0].name).sort()).to.deep.equal([...LANGUAGES].sort());
			const data = JSON.parse(written[0].val);
			expect(data.mode).to.equal('defrost');
			expect(data.values.tl2).to.equal(22);
		});

		it('merkt sich beim Schreiben nur die Werte für das Schema und nur im eingeschalteten Zustand', async () => {
			const adapter = createAdapter();
			adapter.setStateChangedAsync = async () => {};
			adapter.knownStates.add('heatSources.hs1.refrigerant.status');
			adapter.knownStates.add('system.type');

			adapter.schemaEnabled = false;
			await adapter.setValue('heatSources.hs1.refrigerant.status', {}, 'dhw', 'string', 'text');
			expect(adapter.latest.size).to.equal(0);

			adapter.schemaEnabled = true;
			await adapter.setValue('heatSources.hs1.refrigerant.status', {}, 'dhw', 'string', 'text');
			await adapter.setValue('system.type', {}, 'x', 'string', 'text');
			expect(adapter.latest.get('heatSources.hs1.refrigerant.status')).to.equal('dhw');
			expect(adapter.latest.has('system.type')).to.equal(false);
		});
	});
});

describe('Diagnosebericht', () => {
	/**
	 * Adapter that records the states written.
	 *
	 * @param {boolean} enabled - Report switched on
	 * @returns {{ adapter: any, written: { id: string, state: any }[] }} Adapter and the states written
	 */
	function createDiagnosisAdapter(enabled) {
		const adapter = createAdapter();
		/** @type {{ id: string, state: any }[]} */
		const written = [];
		adapter.diagnosisEnabled = enabled;
		adapter.setStateChangedAsync = async (/** @type {string} */ id, /** @type {any} */ state) => {
			written.push({ id, state });
		};
		return { adapter, written };
	}

	it('schreibt nichts, wenn der Bericht ausgeschaltet ist', async () => {
		const { adapter, written } = createDiagnosisAdapter(false);
		adapter.recordDiagnosis('/gateway/brand', { value: 'Buderus' });
		await adapter.writeDiagnosis();
		expect(written).to.deep.equal([]);
		expect(adapter.diagnosis.size).to.equal(0);
	});

	it('enthält Version, erlaubte Geräteeigenschaften, Pfade ohne Namen und Werte ohne Text', async () => {
		const { adapter, written } = createDiagnosisAdapter(true);
		adapter.recordDiagnosis('/gateway/brand', { value: 'Buderus' });
		adapter.recordDiagnosis('/gibt/es/nicht', { value: 1 });
		adapter.recordDiagnosis('/devices/device1/type', { value: 'NEW_TYPE', allowedValues: ['ETRV', 'NEW_TYPE'] });
		await adapter.writeDiagnosis();

		expect(written.length).to.equal(1);
		expect(written[0].id).to.equal('info.diagnosis');
		expect(written[0].state.ack).to.equal(true);
		const report = JSON.parse(written[0].state.val);
		expect(report.adapter).to.equal('9.9.9');
		expect(report.pathsQueried).to.equal(3);
		expect(report.gateway).to.deep.equal({ '/gateway/brand': 'Buderus' });
		expect(report.unnamedPaths).to.deep.equal(['/gibt/es/nicht']);
		expect(report.valuesWithoutText).to.deep.equal({ '/devices/device1/type': ['NEW_TYPE'] });
	});

	it('speichert keine Messwerte', async () => {
		const { adapter, written } = createDiagnosisAdapter(true);
		adapter.recordDiagnosis('/heatSources/hs1/actualPower', { value: 4329, unitOfMeasure: 'W' });
		await adapter.writeDiagnosis();
		expect(written[0].state.val).to.not.include('4329');
	});

	it('vermerkt Pfade ohne Antwort (Verlaufsdaten) nur mit Namen', async () => {
		const { adapter, written } = createDiagnosisAdapter(true);
		adapter.recordDiagnosis('/recordings/gibt/es/nicht');
		await adapter.writeDiagnosis();
		expect(JSON.parse(written[0].state.val).unnamedPaths).to.deep.equal(['/recordings/gibt/es/nicht']);
	});
});

describe('Dateien des Adapters', () => {
	it('package.json und io-package.json haben dieselbe Version', () => {
		expect(ioPackage.common.version).to.equal(packageJson.version);
	});

	it('io-package.json hat für die aktuelle Version eine Neuigkeit in allen Sprachen', () => {
		const news = ioPackage.common.news[packageJson.version];
		expect(news).to.not.equal(undefined);
		expect(Object.keys(news).sort()).to.deep.equal([...LANGUAGES].sort());
	});

	it('alle Namen in lib/names.json gibt es in allen Sprachen', () => {
		for (const section of [
			'paths',
			'templates',
			'keys',
			'suffixes',
			'folders',
			'numberedFolders',
			'info',
			'calculated',
		]) {
			for (const [key, translated] of Object.entries(names[section])) {
				expect(Object.keys(translated).sort(), `${section}: ${key}`).to.deep.equal([...LANGUAGES].sort());
			}
		}
	});

	it('Vorlagen und nummerierte Ordner enthalten den Platzhalter {n}', () => {
		for (const [key, translated] of Object.entries(names.templates)) {
			expect(key, key).to.include('{n}');
			for (const lang of LANGUAGES) {
				expect(translated[lang], `${key} (${lang})`).to.include('{n}');
			}
		}
		for (const [key, translated] of Object.entries(names.numberedFolders)) {
			for (const lang of LANGUAGES) {
				expect(translated[lang], `${key} (${lang})`).to.include('{n}');
			}
		}
	});

	it('alle Texte zu festen Werten sind nicht leer', () => {
		for (const [value, text] of Object.entries(names.stateTexts)) {
			expect(text.trim().length > 0, value).to.equal(true);
		}
	});

	it('alle Übersetzungsdateien der Einstellungen haben dieselben Schlüssel wie en.json', () => {
		const dir = path.join(__dirname, 'admin', 'i18n');
		const english = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'))).sort();
		const files = fs.readdirSync(dir).filter(file => file.endsWith('.json'));
		expect(files.length).to.equal(LANGUAGES.length);
		for (const file of files) {
			const keys = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))).sort();
			expect(keys, file).to.deep.equal(english);
		}
	});

	it('das Anlagenschema ist standardmäßig ausgeschaltet und hat einen Schalter im dritten Reiter', () => {
		expect(ioPackage.native.schemaEnabled).to.equal(false);
		const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'admin', 'jsonConfig.json'), 'utf8'));
		expect(Object.keys(config.items).length).to.equal(5);
		expect(config.items._schemaTab.items.schemaEnabled.type).to.equal('checkbox');
		expect(ioPackage.native.schemaTheme).to.equal('auto');
		const open = config.items._schemaTab.items._openDiagram;
		expect(open.type).to.equal('sendTo');
		expect(open.command).to.equal('openDiagram');
		expect(open.openUrl).to.equal(true);
		const theme = config.items._schemaTab.items.schemaTheme;
		expect(theme.type).to.equal('select');
		expect(theme.options.map(o => o.value)).to.deep.equal(['auto', 'light', 'dark']);
		expect(config.items._schemaTab.items._schemaHint.type).to.equal('staticText');
		expect(ioPackage.native.schemaAnimation).to.equal(true);
		expect(config.items._schemaTab.items.schemaAnimation.type).to.equal('checkbox');
	});

	it('der vierte Reiter für die Verlaufsdiagramme hat Voreinstellungen und alle Texte sind in allen Sprachen übersetzt', () => {
		const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'admin', 'jsonConfig.json'), 'utf8'));
		const tab = config.items._chartsTab;
		expect(tab.items.chartsHistory.type).to.equal('instance');
		expect(tab.items.chartsHistory.adapter).to.equal('_dataSources');
		expect(tab.items._openCharts.type).to.equal('sendTo');
		expect(tab.items._openCharts.command).to.equal('openCharts');
		expect(tab.items._openCharts.openUrl).to.equal(true);
		expect(tab.items._openCharts.disabled).to.equal('!data.chartsHistory');
		expect(tab.items.chartsList.type).to.equal('table');
		expect(tab.items.chartsSeries.type).to.equal('table');
		// four charts, each with a known type and period
		expect(ioPackage.native.chartsList.length).to.equal(4);
		// the first column shows the number of the chart (read only), the rows of the default settings are numbered
		const first = tab.items.chartsList.items[0];
		expect(first.attr).to.equal('n');
		expect(first.readOnly).to.equal(true);
		expect(tab.items.chartsList.items[1].attr).to.equal('active');
		expect(tab.items.chartsList.items[1].type).to.equal('checkbox');
		expect(ioPackage.native.chartsList.map(row => row.n)).to.deep.equal(['1', '2', '3', '4']);
		expect(ioPackage.native.chartsList.every(row => row.active === true)).to.equal(true);
		// Empty titles: the charts page shows "Chart 1" / "Diagramm 1" in the language of the page
		expect(ioPackage.native.chartsList.every(row => row.title === '')).to.equal(true);
		const periods = tab.items.chartsList.items.find(c => c.attr === 'period').options.map(o => o.value);
		ioPackage.native.chartsList.forEach(row => {
			expect(['line', 'bar'].includes(row.type)).to.equal(true);
			expect(periods.includes(row.period)).to.equal(true);
		});
		// every data point belongs to one of the four charts
		expect(ioPackage.native.chartsSeries.length > 0).to.equal(true);
		ioPackage.native.chartsSeries.forEach(row => {
			expect(['1', '2', '3', '4'].includes(row.chart)).to.equal(true);
			expect(row.id.startsWith('bosch-buderus-wp.0.')).to.equal(true);
		});
		// all texts of the tab have a translation in every language
		const texts = new Set();
		const collect = node => {
			if (Array.isArray(node)) {
				node.forEach(collect);
			} else if (node && typeof node === 'object') {
				for (const [key, value] of Object.entries(node)) {
					if (['label', 'text', 'title'].includes(key) && typeof value === 'string' && !/^\d+$/.test(value)) {
						texts.add(value);
					}
					collect(value);
				}
			}
		};
		collect(tab);
		for (const lang of ['de', 'en', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'ru', 'uk', 'zh-cn']) {
			const words = JSON.parse(fs.readFileSync(path.join(__dirname, 'admin', 'i18n', `${lang}.json`), 'utf8'));
			for (const text of texts) {
				expect(Object.prototype.hasOwnProperty.call(words, text), `${lang}: ${text}`).to.equal(true);
			}
		}
	});

	it('der Reiter für die Energie-Seite hat einen Schalter und einen Knopf, und alle Texte sind in allen Sprachen übersetzt', () => {
		const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'admin', 'jsonConfig.json'), 'utf8'));
		const tab = config.items._energyTab;
		expect(tab.items.energyEnabled.type).to.equal('checkbox');
		expect(tab.items._openEnergy.type).to.equal('sendTo');
		expect(tab.items._openEnergy.command).to.equal('openEnergy');
		expect(tab.items._openEnergy.openUrl).to.equal(true);
		expect(tab.items._openEnergy.disabled).to.equal('!data.energyEnabled');
		const texts = new Set();
		const collect = node => {
			if (Array.isArray(node)) {
				node.forEach(collect);
			} else if (node && typeof node === 'object') {
				for (const [key, value] of Object.entries(node)) {
					if (['label', 'text', 'title'].includes(key) && typeof value === 'string') {
						texts.add(value);
					}
					collect(value);
				}
			}
		};
		collect(config.items._energyTab);
		expect(texts.size > 3).to.equal(true);
		for (const lang of LANGUAGES) {
			const words = JSON.parse(fs.readFileSync(path.join(__dirname, 'admin', 'i18n', `${lang}.json`), 'utf8'));
			for (const text of texts) {
				expect(Object.prototype.hasOwnProperty.call(words, text), `${lang}: ${text}`).to.equal(true);
				expect(String(words[text]).trim().length > 0, `${lang}: ${text}`).to.equal(true);
			}
		}
	});

	it('die Diagrammseite liegt im Ordner www und liest nur die Einstellungen aus calculated.charts', () => {
		const page = fs.readFileSync(path.join(__dirname, 'www', 'charts.html'), 'utf8');
		expect(page.includes('calculated.charts')).to.equal(true);
		expect(page.includes('getHistory')).to.equal(true);
		// names and units from the settings are never inserted as HTML
		expect(page.includes('innerHTML')).to.equal(false);
	});

	it('die Seite des Anlagenschemas liegt im Ordner www und es gibt keinen Link mit Platzhalter für die Adresse', () => {
		expect(fs.existsSync(path.join(__dirname, 'www', 'index.html'))).to.equal(true);
		// %ip% is replaced by the setting "ip" of the instance (the gateway), so it must not be used
		expect(ioPackage.common.localLinks).to.equal(undefined);
	});

	it('der Ordner www gehört zum veröffentlichten Paket', () => {
		expect(packageJson.files).to.include('www/');
	});
});

describe('Diagrammseite im Adapter', () => {
	/**
	 * Adapter with stand-ins for the object access.
	 *
	 * @param {Record<string, any>} config - Settings
	 * @returns {{ adapter: any, written: Record<string, any>, deleted: string[] }} Adapter and what it wrote
	 */
	function createChartsAdapter(config) {
		const adapter = createAdapter();
		adapter.config = config;
		/** @type {Record<string, any>} */
		const written = {};
		/** @type {string[]} */
		const deleted = [];
		/** @type {Record<string, any>} */
		const objects = {
			'system.config': { common: { language: 'de' } },
			'bosch-buderus-wp.0.a.b': { common: { name: { en: 'Outdoor', de: 'Außen' }, unit: '°C' } },
			'bosch-buderus-wp.0.c.d': { common: { name: 'Speed', unit: '%' } },
		};
		adapter.getForeignObjectAsync = async (/** @type {string} */ id) => objects[id] ?? null;
		adapter.getObjectAsync = async (/** @type {string} */ id) => (id in written ? { _id: id } : null);
		adapter.delObjectAsync = async (/** @type {string} */ id) => {
			deleted.push(id);
			delete written[id];
		};
		adapter.setValue = async (/** @type {string} */ id, /** @type {any} */ _name, /** @type {any} */ val) => {
			written[id] = val;
		};
		return { adapter, written, deleted };
	}

	const chartsConfig = {
		chartsHistory: 'influxdb.0',
		chartsList: [{ title: 'T', type: 'line', period: '720' }],
		chartsSeries: [
			{ chart: '1', id: 'bosch-buderus-wp.0.a.b' },
			{ chart: '1', id: 'bosch-buderus-wp.0.c.d' },
			{ chart: '1', id: 'bosch-buderus-wp.0.fehlt.nicht.vorhanden' },
		],
	};

	it('schreibt die Einstellungen der Diagrammseite mit Namen in der Systemsprache und Einheiten', async () => {
		const { adapter, written } = createChartsAdapter(chartsConfig);
		await adapter.writeCharts();
		const data = JSON.parse(written['calculated.charts']);
		expect(data.history).to.equal('influxdb.0');
		expect(data.charts[0].series[0].name).to.equal('Außen');
		expect(data.charts[0].series[0].unit).to.equal('°C');
		expect(data.charts[0].series[1].name).to.equal('Speed');
		// an object that does not exist still gets a name from its ID
		expect(data.charts[0].series[2].name).to.equal('vorhanden');
		expect(data.charts[0].series[2].unit).to.equal('');
	});

	it('legt ohne Verlaufsinstanz nichts an und entfernt einen vorhandenen Datenpunkt', async () => {
		const { adapter, written, deleted } = createChartsAdapter({ ...chartsConfig, chartsHistory: '' });
		await adapter.writeCharts();
		expect(Object.keys(written).length).to.equal(0);
		expect(deleted.length).to.equal(0);
		written['calculated.charts'] = '{}';
		await adapter.writeCharts();
		expect(deleted.join(',')).to.equal('calculated.charts');
	});

	it('beantwortet den Befehl openCharts mit der Adresse der Diagrammseite', async () => {
		const { adapter } = createChartsAdapter(chartsConfig);
		/** @type {any[]} */
		const pages = [];
		adapter.diagramLink = async (/** @type {string | undefined} */ page) => {
			pages.push(page);
			return { openUrl: 'x', window: 'y' };
		};
		/** @type {any[]} */
		const answers = [];
		adapter.sendTo = (/** @type {any[]} */ ...args) => answers.push(args);
		await adapter.onMessage({ command: 'openCharts', from: 'a', callback: 1 });
		await adapter.onMessage({ command: 'openDiagram', from: 'a', callback: 2 });
		expect(pages.join(',')).to.equal('charts.html,');
		expect(answers.length).to.equal(2);
	});
});

describe('Energie-Seite', () => {
	/**
	 * History series in the form of extractSeries.
	 *
	 * @param {Record<string, number>} daily - Values per day (YYYY-MM-DD)
	 * @param {Record<string, number>} monthly - Values per month (YYYY-MM)
	 * @returns {{ daily: any[], monthly: any[] }} Series
	 */
	function makeSeries(daily, monthly) {
		return {
			daily: Object.entries(daily).map(([date, value]) => ({ date, value, samples: 1 })),
			monthly: Object.entries(monthly).map(([date, value]) => ({ date, value, samples: 1 })),
		};
	}

	const now = new Date(2027, 0, 2, 12, 0);

	/**
	 * Data of a small system: heating and hot water with history data and counters.
	 *
	 * @returns {{ series: Map<string, any>, counters: Map<string, number>, latest: Map<string, any> }} Input of buildEnergyData
	 */
	function sampleInput() {
		const series = new Map();
		const base = '/recordings/heatSources/emon';
		series.set(
			`${base}/ch/outputProduced`,
			makeSeries({ '2027-01-01': 153.434, '2027-01-02': 114.05 }, { '2026-12': 4522, '2027-01': 267.48 }),
		);
		series.set(
			`${base}/ch/compressor`,
			makeSeries({ '2027-01-01': 48.61, '2027-01-02': 41.94 }, { '2026-12': 1472, '2027-01': 90.55 }),
		);
		series.set(
			`${base}/ch/numberOfStarts`,
			makeSeries({ '2027-01-01': 3, '2027-01-02': 2 }, { '2026-12': 129, '2027-01': 5 }),
		);
		series.set(`${base}/dhw/outputProduced`, makeSeries({ '2027-01-02': 12.7 }, { '2026-12': 410 }));
		series.set(
			`${base}/total/outputProduced`,
			makeSeries({}, { '2026-11': 4796, '2026-12': 4932, '2027-01': 287.29 }),
		);
		series.set(`${base}/total/compressor`, makeSeries({}, { '2026-11': 1601, '2026-12': 1626, '2027-01': 97.6 }));
		series.set(`${base}/total/eheater`, makeSeries({}, { '2026-12': 6 }));
		series.set(`${base}/total/numberOfStarts`, makeSeries({ '2027-01-01': 3, '2027-01-02': 2 }, {}));
		const counters = new Map([
			['heatSources.emon.chConsumption.compressor', 6279.47],
			['heatSources.emon.chConsumption.eheater', 16.85],
			['heatSources.emon.chConsumption.outputProduced', 22449.1],
			['heatSources.emon.dhwConsumption.compressor', 1169.2],
		]);
		const latest = new Map(
			/** @type {[string, any][]} */ ([
				['heatSources.hs1.numberOfStarts.ch', 947],
				['heatSources.hs1.workingTime.ch', 15093072],
				['heatSources.hs1.numberOfStarts.dhw', 338],
				['signals.SC.InstallationDate.Year', 26],
				['signals.SC.InstallationDate.Month', 2],
				['signals.SC.InstallationDate.Day', 20],
			]),
		);
		return { series, counters, latest };
	}

	describe('buildEnergyData', () => {
		it('nimmt die Werte seit Beginn aus den Zählern und vom Gerät', () => {
			const { series, counters, latest } = sampleInput();
			const data = h.buildEnergyData(series, counters, latest, 'auto', now);
			expect(data.periods.all.ch).to.deep.equal({ c: 6279.47, e: 16.85, o: 22449.1, s: 947, w: 15093072 });
			expect(data.periods.all.dhw.c).to.equal(1169.2);
			expect(data.periods.all.dhw.s).to.equal(338);
			// not delivered by this system
			expect(data.periods.all.dhw.w).to.equal(null);
		});

		it('nimmt heute und gestern aus den Tageswerten, diesen und den letzten Monat aus den Monatswerten', () => {
			const { series, counters, latest } = sampleInput();
			const data = h.buildEnergyData(series, counters, latest, 'auto', now);
			expect(data.periods.today.ch.o).to.equal(114.05);
			expect(data.periods.today.ch.s).to.equal(2);
			// rounded to two decimals
			expect(data.periods.yesterday.ch.o).to.equal(153.43);
			expect(data.periods.yesterday.ch.s).to.equal(3);
			expect(data.periods.month.ch.c).to.equal(90.55);
			expect(data.periods.lastMonth.ch.o).to.equal(4522);
			expect(data.periods.lastMonth.dhw.o).to.equal(410);
			// history data that does not exist stays empty
			expect(data.periods.today.dhw.s).to.equal(null);
			expect(data.periods.month.dhw.o).to.equal(null);
		});

		it('liefert Monatswerte für den COP und die Starts der letzten Tage', () => {
			const { series, counters, latest } = sampleInput();
			const data = h.buildEnergyData(series, counters, latest, 'auto', now);
			expect(data.monthly).to.deep.equal([
				{ m: '2026-11', o: 4796, c: 1601, e: 0 },
				{ m: '2026-12', o: 4932, c: 1626, e: 6 },
				{ m: '2027-01', o: 287.29, c: 97.6, e: 0 },
			]);
			expect(data.daily).to.deep.equal([
				{ d: '2027-01-01', s: 3 },
				{ d: '2027-01-02', s: 2 },
			]);
		});

		it('begrenzt die Listen auf 12 Monate und 31 Tage', () => {
			const { series, counters, latest } = sampleInput();
			/** @type {Record<string, number>} */
			const months = {};
			for (let i = 1; i <= 15; i++) {
				months[`2026-${String(i).padStart(2, '0')}`] = i;
			}
			/** @type {Record<string, number>} */
			const days = {};
			for (let i = 1; i <= 40; i++) {
				days[`2026-12-${String(i).padStart(2, '0')}`] = i;
			}
			series.set('/recordings/heatSources/emon/total/outputProduced', makeSeries({}, months));
			series.set('/recordings/heatSources/emon/total/numberOfStarts', makeSeries(days, {}));
			const data = h.buildEnergyData(series, counters, latest, 'auto', now);
			expect(data.monthly.length).to.equal(12);
			expect(data.monthly[11].m).to.equal('2026-15');
			expect(data.daily.length).to.equal(31);
			expect(data.daily[30].d).to.equal('2026-12-40');
		});

		it('macht aus dem Einbaudatum der Anlage ein Datum und lässt ein ungültiges Datum leer', () => {
			const { series, counters, latest } = sampleInput();
			expect(h.buildEnergyData(series, counters, latest, 'auto', now).install).to.equal('2026-02-20');
			latest.set('signals.SC.InstallationDate.Year', 2025);
			expect(h.buildEnergyData(series, counters, latest, 'auto', now).install).to.equal('2025-02-20');
			latest.set('signals.SC.InstallationDate.Month', 13);
			expect(h.buildEnergyData(series, counters, latest, 'auto', now).install).to.equal(null);
			latest.delete('signals.SC.InstallationDate.Month');
			expect(h.buildEnergyData(series, counters, latest, 'auto', now).install).to.equal(null);
		});

		it('kommt ohne jede Angabe zurecht und liefert dann leere Werte', () => {
			const data = h.buildEnergyData(new Map(), new Map(), new Map(), 'auto', now);
			expect(data.install).to.equal(null);
			expect(data.monthly).to.deep.equal([]);
			expect(data.daily).to.deep.equal([]);
			expect(data.periods.all.ch).to.deep.equal({ c: null, e: null, o: null, s: null, w: null });
			expect(data.periods.lastMonth.dhw).to.deep.equal({ c: null, e: null, o: null, s: null, w: null });
		});

		it('übernimmt das Erscheinungsbild, alles Unbekannte gilt als automatisch', () => {
			const args = /** @type {const} */ ([new Map(), new Map(), new Map()]);
			expect(h.buildEnergyData(...args, 'dark', now).theme).to.equal('dark');
			expect(h.buildEnergyData(...args, 'light', now).theme).to.equal('light');
			expect(h.buildEnergyData(...args, 'violett', now).theme).to.equal('auto');
		});

		it('zeigt standardmäßig alle Teile der Seite und lässt ausgeschaltete weg', () => {
			const args = /** @type {const} */ ([new Map(), new Map(), new Map(), 'auto', now]);
			const all = { ring: true, gauges: true, starts: true, energy: true, monthly: true, daily: true };
			expect(h.buildEnergyData(...args).show).to.deep.equal(all);
			expect(h.buildEnergyData(...args, {}).show).to.deep.equal(all);
			expect(h.buildEnergyData(...args, { monthly: false, daily: false, ring: undefined }).show).to.deep.equal({
				...all,
				monthly: false,
				daily: false,
			});
		});

		it('liefert bei gleichen Werten denselben Text', () => {
			const { series, counters, latest } = sampleInput();
			const first = JSON.stringify(h.buildEnergyData(series, counters, latest, 'auto', now));
			const second = JSON.stringify(h.buildEnergyData(series, counters, latest, 'auto', now));
			expect(first).to.equal(second);
		});
	});

	describe('Datenpunkt calculated.energy', () => {
		/**
		 * Adapter that records what setValue receives.
		 *
		 * @param {boolean} enabled - Energy page switched on
		 * @returns {{ adapter: any, written: { id: string, name: any, val: any }[] }} Adapter and the values written
		 */
		function createEnergyAdapter(enabled) {
			const adapter = createAdapter();
			/** @type {{ id: string, name: any, val: any }[]} */
			const written = [];
			adapter.energyEnabled = enabled;
			adapter.setValue = async (/** @type {string} */ id, /** @type {any} */ name, /** @type {any} */ val) => {
				written.push({ id, name, val });
			};
			return { adapter, written };
		}

		it('schreibt nichts, wenn die Energie-Seite ausgeschaltet ist', async () => {
			const { adapter, written } = createEnergyAdapter(false);
			await adapter.writeEnergy();
			expect(written).to.deep.equal([]);
		});

		it('schreibt die Daten als JSON-Text mit Namen in allen Sprachen', async () => {
			const { adapter, written } = createEnergyAdapter(true);
			adapter.counters.set('heatSources.emon.chConsumption.outputProduced', 100);
			adapter.latest.set('heatSources.hs1.numberOfStarts.ch', 7);
			await adapter.writeEnergy();
			expect(written.length).to.equal(1);
			expect(written[0].id).to.equal('calculated.energy');
			expect(Object.keys(written[0].name).sort()).to.deep.equal([...LANGUAGES].sort());
			const data = JSON.parse(written[0].val);
			expect(data.periods.all.ch.o).to.equal(100);
			expect(data.periods.all.ch.s).to.equal(7);
		});

		it('merkt sich beim Schreiben nur die Werte für die Energie-Seite und nur im eingeschalteten Zustand', async () => {
			const adapter = createAdapter();
			adapter.setStateChangedAsync = async () => {};
			adapter.knownStates.add('heatSources.hs1.numberOfStarts.ch');
			adapter.knownStates.add('system.type');

			adapter.energyEnabled = false;
			await adapter.setValue('heatSources.hs1.numberOfStarts.ch', {}, 947, 'number', 'value');
			expect(adapter.latest.size).to.equal(0);

			adapter.energyEnabled = true;
			await adapter.setValue('heatSources.hs1.numberOfStarts.ch', {}, 947, 'number', 'value');
			await adapter.setValue('system.type', {}, 'x', 'string', 'text');
			expect(adapter.latest.get('heatSources.hs1.numberOfStarts.ch')).to.equal(947);
			expect(adapter.latest.has('system.type')).to.equal(false);
		});

		it('beantwortet den Befehl openEnergy mit der Adresse der Energie-Seite', async () => {
			const adapter = createAdapter();
			/** @type {any[]} */
			const pages = [];
			adapter.diagramLink = async (/** @type {string | undefined} */ page) => {
				pages.push(page);
				return { openUrl: 'x', window: 'y' };
			};
			/** @type {any[]} */
			const answers = [];
			adapter.sendTo = (/** @type {any[]} */ ...args) => answers.push(args);
			await adapter.onMessage({ command: 'openEnergy', from: 'a', callback: 1 });
			expect(pages.join(',')).to.equal('energie.html');
			expect(answers.length).to.equal(1);
		});
	});

	describe('Dateien', () => {
		const page = fs.readFileSync(path.join(__dirname, 'www', 'energie.html'), 'utf8');

		it('die Energie-Seite liegt im Ordner www und liest nur den Datenpunkt calculated.energy', () => {
			expect(page).to.include("readState('calculated.energy')");
			expect(page).to.not.include('calculated.schema');
			expect(page).to.not.include('calculated.charts');
		});

		it('die Energie-Seite enthält keine Adresse und keinen Platzhalter für die Adresse', () => {
			expect(page).to.not.match(/https?:\/\/(?!www\.w3\.org)/);
		});

		it('die Schema- und die Diagrammseite haben einen Knopf zur Energie-Seite', () => {
			for (const file of ['index.html', 'charts.html']) {
				const other = fs.readFileSync(path.join(__dirname, 'www', file), 'utf8');
				expect(other, file).to.include('energie.html');
			}
		});

		it('die Energie-Seite ist in den Voreinstellungen ausgeschaltet', () => {
			expect(ioPackage.native.energyEnabled).to.equal(false);
			for (const key of ['Ring', 'Gauges', 'Starts', 'Energy', 'Monthly', 'Daily']) {
				expect(ioPackage.native[`energyShow${key}`], key).to.equal(true);
			}
		});
	});
});
