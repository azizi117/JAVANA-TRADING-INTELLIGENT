#!/usr/bin/env python3
"""JAVANA forward-direction paper analysis. Read-only public market data; never places orders."""
from __future__ import annotations
import json, math, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://api.toobit.com"
OUT = Path("data/analysis.json")
HISTORY = Path("data/signals.json")
STRATEGY_AUDIT = Path("data/strategy_audit.json")
TIMEFRAMES = {"5m": 300_000, "15m": 900_000, "1h": 3_600_000}
REQUEST_DELAY_SECONDS = 0.12
MAX_HISTORY = 1000

def get_json(path, params=None):
    query = urllib.parse.urlencode(params or {})
    url = BASE + path + (("?" + query) if query else "")
    req = urllib.request.Request(url, headers={"Accept":"application/json","User-Agent":"JAVANA-SMART-TRADING/1.0"})
    last = None
    for attempt in range(5):
        try:
            time.sleep(REQUEST_DELAY_SECONDS)
            with urllib.request.urlopen(req, timeout=25) as response:
                return json.loads(response.read().decode("utf-8"))
        except Exception as exc:
            last = exc
            if attempt < 4:
                time.sleep(min(2 ** attempt, 12))
    raise RuntimeError(f"Toobit request failed: {url}: {last}")

def ema(values, period):
    if len(values) < period: raise ValueError("insufficient EMA candles")
    value = sum(values[:period]) / period
    alpha = 2 / (period + 1)
    for item in values[period:]: value = item * alpha + value * (1-alpha)
    return value

def rsi(values, period=14):
    if len(values) <= period: raise ValueError("insufficient RSI candles")
    changes = [b-a for a,b in zip(values[-period-1:-1], values[-period:])]
    gain = sum(max(x,0) for x in changes) / period
    loss = sum(max(-x,0) for x in changes) / period
    if loss == 0: return 100.0 if gain else 50.0
    return 100 - 100/(1 + gain/loss)

def atr(candles, period=14):
    if len(candles) <= period: raise ValueError("insufficient ATR candles")
    ranges=[]
    for prev, cur in zip(candles[-period-1:-1], candles[-period:]):
        ranges.append(max(cur["high"]-cur["low"], abs(cur["high"]-prev["close"]), abs(cur["low"]-prev["close"])))
    return sum(ranges)/period

def parse_mark(rows):
    if isinstance(rows, dict): rows = rows.get("data", rows.get("result", []))
    out=[]
    for x in rows or []:
        try:
            out.append({"time":int(x.get("time",x.get("t",0))),
                "open":float(x.get("open",x.get("o"))),"high":float(x.get("high",x.get("h"))),
                "low":float(x.get("low",x.get("l"))),"close":float(x.get("close",x.get("c")))})
        except (TypeError,ValueError): continue
    return sorted(out,key=lambda x:x["time"])

def parse_spot(rows):
    rows = rows.get("data",[]) if isinstance(rows,dict) else rows
    out=[]
    for x in rows or []:
        try: out.append((int(x[0]),float(x[5])))
        except (TypeError,ValueError,IndexError): continue
    return dict(out)

def candles_for(symbol, index_symbol, tf, now_ms):
    duration=TIMEFRAMES[tf]
    mark=parse_mark(get_json("/quote/v1/markPrice/klines",{"symbol":symbol,"interval":tf,"from":now_ms-duration*260,"to":now_ms,"limit":260}))
    spot=parse_spot(get_json("/quote/v1/klines",{"symbol":index_symbol,"interval":tf,"startTime":now_ms-duration*260,"endTime":now_ms,"limit":260}))
    for c in mark: c["volume"]=spot.get(c["time"],0.0)
    # Discard the currently-forming candle. All indicators use closed candles only.
    if mark and now_ms < mark[-1]["time"] + duration: mark=mark[:-1]
    return mark

def build_levels(side, entry, atr_value):
    if side not in ('BUY','SELL') or entry <= 0 or atr_value <= 0:
        raise ValueError('invalid side, entry or ATR')
    risk=1.5*atr_value
    if side=='BUY': return {'sl':entry-risk,'tp1':entry+2*risk,'tp2':entry+2.5*risk,'tp3':entry+3*risk,'risk':risk,'rr':2.0}
    return {'sl':entry+risk,'tp1':entry-2*risk,'tp2':entry-2.5*risk,'tp3':entry-3*risk,'risk':risk,'rr':3.0}

STRATEGIES = [
    ("01","EMA 20 / EMA 50","Trend"),("02","EMA 50 / EMA 200","Trend"),("03","SMA Trend Analysis","Trend"),("04","Supertrend","Trend"),("05","ADX Trend Strength","Trend"),
    ("06","RSI","Momentum"),("07","MACD","Momentum"),("08","Stochastic RSI","Momentum"),("09","CCI","Momentum"),("10","Momentum Indicator","Momentum"),
    ("11","Smart Money Concepts","Structure"),("12","Order Block","Structure"),("13","Fair Value Gap","Structure"),("14","Liquidity Sweep","Structure"),("15","Break of Structure","Structure"),("16","Change of Character","Structure"),
    ("17","VWAP","Volume/Volatility"),("18","Volume Profile","Volume/Volatility"),("19","On Balance Volume","Volume/Volatility"),("20","Bollinger Bands","Volume/Volatility"),("21","ATR Volatility","Volume/Volatility"),
    ("22","Fibonacci Retracement","Technical"),("23","Fibonacci Extension","Technical"),("24","Price Action","Technical"),("25","Candlestick Patterns","Technical"),("26","Support and Resistance","Technical"),
    ("27","Multi-Timeframe Analysis","Final"),("28","Divergence Detection","Final"),("29","Breakout and Retest","Final"),("30","Economic News Filter","Final")
]

def sma(values, period):
    if len(values)<period: raise ValueError("insufficient SMA candles")
    return sum(values[-period:])/period

def macd_hist(values):
    line=[]
    for i in range(26,len(values)+1):
        sample=values[:i]
        line.append(ema(sample,12)-ema(sample,26))
    if len(line)<9: raise ValueError("insufficient MACD history")
    return line[-1]-ema(line,9)

def stoch_rsi(values):
    series=[rsi(values[:i+1]) for i in range(14,len(values))]
    if len(series)<14: raise ValueError("insufficient Stoch RSI history")
    lo,hi=min(series[-14:]),max(series[-14:])
    return 50.0 if hi==lo else 100*(series[-1]-lo)/(hi-lo)

def cci(candles, period=20):
    typical=[(x["high"]+x["low"]+x["close"])/3 for x in candles[-period:]]
    mean=sum(typical)/period; dev=sum(abs(x-mean) for x in typical)/period
    return 0.0 if dev==0 else (typical[-1]-mean)/(0.015*dev)

def adx_value(candles, period=14):
    if len(candles)<period*2+1: raise ValueError("insufficient ADX candles")
    plus=[]; minus=[]; trs=[]
    for prev,cur in zip(candles[-period-1:-1],candles[-period:]):
        up=cur["high"]-prev["high"]; down=prev["low"]-cur["low"]
        plus.append(up if up>down and up>0 else 0); minus.append(down if down>up and down>0 else 0)
        trs.append(max(cur["high"]-cur["low"],abs(cur["high"]-prev["close"]),abs(cur["low"]-prev["close"])))
    tr=sum(trs) or 1e-12; p=100*sum(plus)/tr; m=100*sum(minus)/tr
    return 100*abs(p-m)/(p+m) if p+m else 0.0

def supertrend_side(candles):
    a=atr(candles,10); mid=(candles[-1]["high"]+candles[-1]["low"])/2
    close=candles[-1]["close"]
    return "BUY" if close>mid+3*a else "SELL" if close<mid-3*a else (
        "BUY" if close>candles[-10]["close"] else "SELL" if close<candles[-10]["close"] else "HOLD")

def _swing(candles, lookback=20):
    sample=candles[-lookback-1:-1]
    return max(x["high"] for x in sample),min(x["low"] for x in sample)

def _eval_strategy(sid,candles,c15,c1h):
    closes=[x["close"] for x in candles]; last=candles[-1]; prev=candles[-2]
    side="HOLD"; detail="Evaluated; no directional confirmation"
    if sid=="01": side="BUY" if ema(closes,20)>ema(closes,50) else "SELL"
    elif sid=="02": side="BUY" if ema(closes,50)>ema(closes,200) else "SELL"
    elif sid=="03": side="BUY" if sma(closes,20)>sma(closes,50) else "SELL"
    elif sid=="04": side=supertrend_side(candles)
    elif sid=="05":
        v=adx_value(candles)
        if v>=20: side="BUY" if ema(closes,20)>ema(closes,50) else "SELL"
        detail=f"ADX={v:.1f}; threshold 20"
    elif sid=="06":
        v=rsi(closes)
        if v>=55: side="BUY"
        elif v<=45: side="SELL"
        detail=f"RSI14={v:.1f}"
    elif sid=="07":
        v=macd_hist(closes); side="BUY" if v>0 else "SELL" if v<0 else "HOLD"; detail=f"MACD histogram={v:.8g}"
    elif sid=="08":
        v=stoch_rsi(closes)
        if v>=60: side="BUY"
        elif v<=40: side="SELL"
        detail=f"Stoch RSI={v:.1f}"
    elif sid=="09":
        v=cci(candles)
        if v>=50: side="BUY"
        elif v<=-50: side="SELL"
        detail=f"CCI={v:.1f}"
    elif sid=="10":
        v=closes[-1]-closes[-11]; side="BUY" if v>0 else "SELL" if v<0 else "HOLD"; detail=f"10-candle momentum={v:.8g}"
    elif sid in ("11","15","16"):
        sh,sl=_swing(candles,20); old_sh,old_sl=_swing(candles[:-10],20)
        if last["close"]>sh: side="BUY"
        elif last["close"]<sl: side="SELL"
        elif sid=="16" and closes[-1]>old_sh and closes[-10]<old_sh: side="BUY"
        elif sid=="16" and closes[-1]<old_sl and closes[-10]>old_sl: side="SELL"
        detail=f"Swing high={sh:.8g}; swing low={sl:.8g}"
    elif sid=="12":
        sh,sl=_swing(candles,20)
        if last["close"]>sh and any(x["close"]<x["open"] for x in candles[-8:-1]): side="BUY"
        elif last["close"]<sl and any(x["close"]>x["open"] for x in candles[-8:-1]): side="SELL"
        detail="Heuristic last-opposing-candle order block"
    elif sid=="13":
        x,y,z=candles[-3:]
        if z["low"]>x["high"]: side="BUY"
        elif z["high"]<x["low"]: side="SELL"
        detail="Three-candle fair-value-gap heuristic"
    elif sid=="14":
        sh,sl=_swing(candles,20)
        if last["low"]<sl and last["close"]>sl: side="BUY"
        elif last["high"]>sh and last["close"]<sh: side="SELL"
        detail="Sweep and close-back inside prior range"
    elif sid=="17":
        vol=sum(x["volume"] for x in candles[-20:])
        if vol<=0: raise ValueError("volume unavailable for VWAP")
        v=sum(((x["high"]+x["low"]+x["close"])/3)*x["volume"] for x in candles[-20:])/vol
        side="BUY" if last["close"]>v else "SELL" if last["close"]<v else "HOLD"; detail=f"20-candle VWAP={v:.8g}"
    elif sid=="18":
        sample=candles[-40:]; bins={}
        for x in sample:
            k=round(x["close"],max(0,int(5-math.log10(max(abs(x["close"]),1e-12)))))
            bins[k]=bins.get(k,0)+x["volume"]
        if not bins or max(bins.values())<=0: raise ValueError("volume profile unavailable")
        poc=max(bins,key=bins.get); side="BUY" if last["close"]>poc else "SELL" if last["close"]<poc else "HOLD"; detail=f"Approximate volume POC={poc}"
    elif sid=="19":
        obv=0.0
        for x,y in zip(candles[-21:-1],candles[-20:]):
            obv += y["volume"] if y["close"]>x["close"] else -y["volume"] if y["close"]<x["close"] else 0
        side="BUY" if obv>0 else "SELL" if obv<0 else "HOLD"; detail="20-candle OBV slope"
    elif sid=="20":
        mid=sma(closes,20); sd=math.sqrt(sum((x-mid)**2 for x in closes[-20:])/20)
        if last["close"]>mid+2*sd: side="BUY"
        elif last["close"]<mid-2*sd: side="SELL"
        detail="Bollinger 20,2 breakout"
    elif sid=="21":
        v=atr(candles); side="BUY" if last["close"]>prev["close"] else "SELL" if last["close"]<prev["close"] else "HOLD"
        detail=f"ATR14={v:.8g}; volatility context"
    elif sid=="22":
        hi,lo=_swing(candles,50); level=lo+(hi-lo)*0.618
        side="BUY" if last["close"]>level and last["close"]>prev["close"] else "SELL" if last["close"]<level and last["close"]<prev["close"] else "HOLD"
        detail=f"61.8% retracement={level:.8g}"
    elif sid=="23":
        hi,lo=_swing(candles,50); ext=lo+(hi-lo)*1.618
        side="BUY" if last["close"]>ext else "SELL" if last["close"]<lo-(hi-lo)*0.618 else "HOLD"
        detail="1.618 swing extension breakout"
    elif sid=="24":
        side="BUY" if last["close"]>prev["high"] else "SELL" if last["close"]<prev["low"] else "HOLD"
        detail="Previous-candle high/low price action break"
    elif sid=="25":
        body=abs(last["close"]-last["open"]); rng=max(last["high"]-last["low"],1e-12)
        if last["close"]>last["open"] and body/rng>=0.65: side="BUY"
        elif last["close"]<last["open"] and body/rng>=0.65: side="SELL"
        detail=f"Strong-body candle ratio={body/rng:.2f}"
    elif sid=="26":
        hi,lo=_swing(candles,30); mid=(hi+lo)/2
        side="BUY" if last["close"]>mid and last["close"]>prev["close"] else "SELL" if last["close"]<mid and last["close"]<prev["close"] else "HOLD"
        detail=f"30-candle range midpoint={mid:.8g}"
    elif sid=="27":
        u5=ema(closes,20)>ema(closes,50); u15=ema([x["close"] for x in c15],20)>ema([x["close"] for x in c15],50)
        u1=ema([x["close"] for x in c1h],20)>ema([x["close"] for x in c1h],50)
        side="BUY" if u5 and u15 and u1 else "SELL" if not u5 and not u15 and not u1 else "HOLD"
        detail=f"5m/15m/1h alignment={int(u5)}{int(u15)}{int(u1)}"
    elif sid=="28":
        r1=rsi(closes[-30:-10]); r2=rsi(closes[-20:]); p1=max(closes[-30:-10]); p2=max(closes[-20:])
        l1=min(closes[-30:-10]); l2=min(closes[-20:])
        if p2>p1 and r2<r1: side="SELL"
        elif l2<l1 and r2>r1: side="BUY"
        detail="Price/RSI divergence heuristic"
    elif sid=="29":
        hi,lo=_swing(candles,20); prior=candles[-4:-1]
        if last["close"]>hi and min(x["low"] for x in prior)<=hi*1.002: side="BUY"
        elif last["close"]<lo and max(x["high"] for x in prior)>=lo*0.998: side="SELL"
        detail="Breakout followed by proximity retest"
    elif sid=="30":
        raise RuntimeError("Economic news feed is not connected; critical filter BLOCKED")
    return side,detail

def evaluate_strategies(c5,c15,c1h):
    results=[]
    for sid,name,group in STRATEGIES:
        try:
            side,detail=_eval_strategy(sid,c5,c15,c1h)
            results.append({"id":sid,"name":name,"group":group,"available":True,"side":side,"detail":detail,"blocking":False})
        except Exception as exc:
            results.append({"id":sid,"name":name,"group":group,"available":False,"side":"HOLD","detail":str(exc)[:180],"blocking":sid=="30"})
    return results

def analyze(symbol,entry,c5,c15,c1h):
    if min(len(c5),len(c15),len(c1h))<60:
        return {"symbol":symbol,"status":"NO TRADE","reason":"Insufficient closed-candle market data","strategies":[]}
    results=evaluate_strategies(c5,c15,c1h); valid=[x for x in results if x["available"]]
    buys=sum(x["side"]=="BUY" for x in valid); sells=sum(x["side"]=="SELL" for x in valid)
    side="BUY" if buys>sells else "SELL" if sells>buys else "HOLD"
    agree=max(buys,sells); count=len(valid); score=round(100*agree/count) if count else 0
    groups={g for g in {x["group"] for x in valid} if sum(x["side"]==side and x["group"]==g for x in valid)>=2} if side!="HOLD" else set()
    blockers=[x for x in results if x["blocking"]]
    levels={}
    try:
        if side in ("BUY","SELL"): levels=build_levels(side,entry,atr(c5))
    except Exception: pass
    rr=levels.get("rr",0)
    if side=="HOLD": status="NO TRADE"; reason="No directional consensus"
    elif count<20: status="WAITING FOR CONFIRMATION"; reason="Fewer than 20 strategies are evaluable"
    elif blockers: status="REJECTED"; reason="Critical economic news filter is blocked: no verified news feed"
    elif agree<18 or len(groups)<5 or score<85: status="WAITING FOR CONFIRMATION"; reason="Confirmation thresholds not met"
    elif rr<2: status="REJECTED"; reason="Risk/reward below 1:2"
    else: status="APPROVED"; reason="All strict confirmation gates passed"
    return {"symbol":symbol,"side":side,"status":status,"reason":reason,"strategies":results,
        "valid_strategies":count,"confirmations":agree,"confirmation_groups":len(groups),"score":score,
        "risk_reward":rr,"entry":entry,"levels":levels,"timeframe":"15m","mode":"FORWARD_PAPER",
        "created_at":datetime.now(timezone.utc).isoformat()}

def eligible_contracts(info):
    rows = info.get("contracts", []) if isinstance(info, dict) else []
    return [item for item in rows
        if item.get("status") == "TRADING"
        and item.get("quoteAsset") == "USDT"
        and item.get("inverse") is False
        and item.get("index")]

def read_json(path, default):
    try: return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError: return default

def main():
    now_ms=int(time.time()*1000)
    info=get_json("/api/v1/exchangeInfo")
    contracts=eligible_contracts(info)
    tickers=get_json("/quote/v1/contract/ticker/24hr")
    ticker_map={x.get("s"):x for x in tickers if isinstance(x,dict)}
    ranked=[]
    for c in contracts:
        try: qv=float(ticker_map.get(c["symbol"],{}).get("qv",0) or 0)
        except (TypeError,ValueError): qv=0
        ranked.append((qv,c))
    ranked.sort(key=lambda x:x[0],reverse=True)
    # No volume threshold and no symbol cap: attempt every eligible active USDT contract.
    old=read_json(HISTORY,{"signals":[]})
    history=old.get("signals",[]) if isinstance(old,dict) else []
    seen={x.get("key") for x in history}
    new=[]
    errors=[]
    analyzed=0
    no_signal=0
    skipped=0
    audit=[]
    previous_audit=read_json(STRATEGY_AUDIT,{"evaluations":[]})
    audit_history=previous_audit.get("evaluations",[]) if isinstance(previous_audit,dict) else []
    for _,contract in ranked:
        symbol=contract["symbol"]
        try:
            index_symbol=contract["index"]
            cs={tf:candles_for(symbol,index_symbol,tf,now_ms) for tf in TIMEFRAMES}
            ticker=ticker_map.get(symbol,{})
            mark=get_json("/quote/v1/markPrice",{"symbol":symbol})
            entry=float(mark.get("price")) if isinstance(mark,dict) and mark.get("price") is not None else float(ticker.get("c"))
            evaluation=analyze(symbol,entry,cs["5m"],cs["15m"],cs["1h"])
            analyzed += 1
            audit.append(evaluation)
            audit_history.append(evaluation)
            if evaluation.get("status") != "APPROVED":
                no_signal += 1
                continue
            key=f'{symbol}:{evaluation["created_at"][:16]}:{evaluation["side"]}'
            if key in seen: continue
            levels=evaluation["levels"]
            candidate={"key":key,"symbol":symbol,"side":evaluation["side"],"entry":entry,
                "sl":levels["sl"],"tp1":levels["tp1"],"tp2":levels["tp2"],"tp3":levels["tp3"],
                "risk_reward":evaluation["risk_reward"],"ai_score":evaluation["score"],
                "confirmations":evaluation["confirmations"],"valid_strategies":evaluation["valid_strategies"],
                "confirmation_groups":evaluation["confirmation_groups"],"strategy_results":evaluation["strategies"],
                "timeframe":"15m","created_at":evaluation["created_at"],"status":"APPROVED","mode":"FORWARD_PAPER"}
            history.append(candidate); seen.add(key); new.append(candidate)
        except Exception as exc:
            skipped += 1
            errors.append({"symbol":symbol,"error":str(exc)[:240]})
    history=history[-MAX_HISTORY:]
    top_markets=[]
    for qv, contract in ranked:
        ticker=ticker_map.get(contract["symbol"],{})
        try:
            top_markets.append({"symbol":contract["symbol"],"price":float(ticker.get("c")),
                "change_24h":float(ticker.get("P",0) or 0),"quote_volume":qv})
        except (TypeError,ValueError): pass
    payload={"schema":1,"mode":"FORWARD_PAPER","source":"Toobit public USDT-M futures market data",
        "updated_at":datetime.now(timezone.utc).isoformat(),"symbols_available":len(contracts),
        "symbols_scanned":len(ranked),"symbols_analyzed":analyzed,"symbols_no_signal":no_signal,
        "symbols_failed":skipped,"signals_generated":len(new),"errors":errors,"signals":new,"markets":top_markets,"strategy_audit":audit,
        "status":"OK" if not errors else ("PARTIAL" if analyzed else "ERROR")}
    OUT.parent.mkdir(parents=True,exist_ok=True)
    OUT.write_text(json.dumps(payload,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    HISTORY.write_text(json.dumps({"schema":1,"mode":"FORWARD_PAPER","signals":history},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    STRATEGY_AUDIT.write_text(json.dumps({"schema":1,"updated_at":payload["updated_at"],"evaluations":audit_history[-10000:]},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({"available":len(contracts),"scanned":len(ranked),"analyzed":analyzed,
        "no_signal":no_signal,"failed":skipped,"new_signals":len(new),"status":payload["status"]}))

if __name__=="__main__": main()
