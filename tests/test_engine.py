import unittest
from engine import ema, rsi, build_levels, parse_mark, eligible_contracts, STRATEGIES, evaluate_strategies, analyze

class EngineTests(unittest.TestCase):
    def test_ema_tracks_uptrend(self):
        values=list(range(1,61))
        self.assertGreater(ema(values,20),ema(values,50))

    def test_rsi_is_bounded(self):
        value=rsi([100+i*0.2+(i%2)*0.1 for i in range(40)])
        self.assertGreaterEqual(value,0)
        self.assertLessEqual(value,100)

    def test_buy_levels_keep_buy_direction(self):
        levels=build_levels('BUY',100,2)
        self.assertLess(levels['sl'],100)
        self.assertGreater(levels['tp1'],100)
        self.assertGreater(levels['tp2'],levels['tp1'])

    def test_sell_levels_keep_sell_direction(self):
        levels=build_levels('SELL',100,2)
        self.assertGreater(levels['sl'],100)
        self.assertLess(levels['tp1'],100)
        self.assertLess(levels['tp2'],levels['tp1'])

    def test_invalid_direction_is_rejected(self):
        with self.assertRaises(ValueError): build_levels('HOLD',100,2)

    def test_all_active_usdt_contracts_are_kept_without_volume_filter(self):
        info={'contracts':[
            {'symbol':'AAAUSDT','status':'TRADING','quoteAsset':'USDT','inverse':False,'index':'AAA'},
            {'symbol':'BBBUSDT','status':'TRADING','quoteAsset':'USDT','inverse':False,'index':'BBB'},
            {'symbol':'OLDUSDT','status':'STOPPED','quoteAsset':'USDT','inverse':False,'index':'OLD'},
            {'symbol':'CCCUSD','status':'TRADING','quoteAsset':'USD','inverse':False,'index':'CCC'}]}
        selected=eligible_contracts(info)
        self.assertEqual([x['symbol'] for x in selected],['AAAUSDT','BBBUSDT'])

    def test_mark_candles_are_sorted(self):
        rows=[{'t':2000,'o':'2','h':'3','l':'1','c':'2.5'},{'t':1000,'o':'1','h':'2','l':'0.5','c':'1.5'}]
        self.assertEqual([x['time'] for x in parse_mark(rows)],[1000,2000])


    def make_candles(self, n=260, offset=0):
        rows=[]
        for i in range(n):
            close=100+offset+i*0.08+((i%7)-3)*0.025
            rows.append({"time":i*300000,"open":close-0.03,"high":close+0.12,"low":close-0.12,
                         "close":close,"volume":1000+(i%9)*50})
        return rows

    def test_all_thirty_strategy_slots_are_evaluated(self):
        c=self.make_candles()
        results=evaluate_strategies(c,c,c)
        self.assertEqual(len(STRATEGIES),30)
        self.assertEqual(len(results),30)
        self.assertEqual([x["id"] for x in results],[x[0] for x in STRATEGIES])

    def test_missing_news_feed_is_a_critical_blocker(self):
        c=self.make_candles()
        results=evaluate_strategies(c,c,c)
        news=results[-1]
        self.assertEqual(news["id"],"30")
        self.assertFalse(news["available"])
        self.assertTrue(news["blocking"])

    def test_no_signal_can_be_approved_without_news_feed(self):
        c=self.make_candles()
        result=analyze("TESTUSDT",130,c,c,c)
        self.assertEqual(result["status"],"REJECTED")
        self.assertIn("news",result["reason"].lower())

    def test_levels_include_three_targets_and_minimum_two_to_one_rr(self):
        levels=build_levels("BUY",100,2)
        self.assertGreater(levels["tp3"],levels["tp2"])
        self.assertEqual(levels["rr"],2.0)

if __name__=='__main__': unittest.main()
