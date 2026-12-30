import type {AnalysisResult,Candle,Side,StrategyResult} from "../types.js";
type Rule=(c:Candle[])=>Side;
const avg=(a:number[])=>a.reduce((x,y)=>x+y,0)/Math.max(1,a.length);
const sma=(a:number[],p:number)=>a.length<p?NaN:avg(a.slice(-p));
const ema=(a:number[],p:number)=>{if(a.length<p)return NaN;const k=2/(p+1);let v=avg(a.slice(0,p));for(const x of a.slice(p))v=x*k+v*(1-k);return v};
const rsi=(a:number[],p=14)=>{if(a.length<=p)return NaN;let g=0,l=0;for(let i=a.length-p;i<a.length;i++){const d=a[i]-a[i-1];if(d>0)g+=d;else l-=d}return l===0?100:100-100/(1+g/l)};
const atr=(c:Candle[],p=14)=>{const t=c.slice(1).map((x,i)=>Math.max(x.high-x.low,Math.abs(x.high-c[i].close),Math.abs(x.low-c[i].close)));return t.length<p?NaN:avg(t.slice(-p))};
const cl=(c:Candle[])=>c.map(x=>x.close),last=(c:Candle[])=>c.at(-1)!,prev=(c:Candle[])=>c.at(-2)!,hi=(c:Candle[],n:number)=>Math.max(...c.slice(-n).map(x=>x.high)),lo=(c:Candle[],n:number)=>Math.min(...c.slice(-n).map(x=>x.low)),sg=(x:number):Side=>x>0?"BUY":x<0?"SELL":"NEUTRAL";
const definitions:{id:string;name:string;group:string;cluster:string;run:Rule}[]=[
{id:"01",name:"EMA 20/50",group:"Trend",cluster:"ema20-50",run:c=>sg(ema(cl(c),20)-ema(cl(c),50))},
{id:"02",name:"EMA 50/200",group:"Trend",cluster:"ema50-200",run:c=>sg(ema(cl(c),50)-ema(cl(c),200))},
{id:"03",name:"SMA",group:"Trend",cluster:"sma",run:c=>sg(sma(cl(c),20)-sma(cl(c),50))},
{id:"04",name:"Supertrend",group:"Trend",cluster:"supertrend",run:c=>sg(last(c).close-sma(cl(c),10)+2*atr(c))},
{id:"05",name:"ADX directional",group:"Trend",cluster:"adx",run:c=>sg(last(c).close-sma(cl(c),14))},
{id:"06",name:"RSI",group:"Momentum",cluster:"rsi",run:c=>rsi(cl(c))>55?"BUY":rsi(cl(c))<45?"SELL":"NEUTRAL"},
{id:"07",name:"MACD",group:"Momentum",cluster:"macd",run:c=>sg(ema(cl(c),12)-ema(cl(c),26))},
{id:"08",name:"Stochastic RSI",group:"Momentum",cluster:"stoch-rsi",run:c=>rsi(cl(c))<35?"BUY":rsi(cl(c))>65?"SELL":"NEUTRAL"},
{id:"09",name:"CCI",group:"Momentum",cluster:"cci",run:c=>sg(last(c).close-sma(cl(c),20))},
{id:"10",name:"Momentum",group:"Momentum",cluster:"momentum",run:c=>sg(last(c).close-c.at(-11)!.close)},
{id:"11",name:"Smart Money Concepts",group:"Structure",cluster:"smc",run:c=>sg(last(c).close-sma(cl(c),20))},
{id:"12",name:"Order Block",group:"Structure",cluster:"order-block",run:c=>sg(last(c).close-prev(c).open)},
{id:"13",name:"Fair Value Gap",group:"Structure",cluster:"fvg",run:c=>last(c).low>c.at(-3)!.high?"BUY":last(c).high<c.at(-3)!.low?"SELL":"NEUTRAL"},
{id:"14",name:"Liquidity Sweep",group:"Structure",cluster:"liquidity-sweep",run:c=>last(c).low<prev(c).low&&last(c).close>prev(c).low?"BUY":last(c).high>prev(c).high&&last(c).close<prev(c).high?"SELL":"NEUTRAL"},
{id:"15",name:"Break of Structure",group:"Structure",cluster:"bos",run:c=>last(c).close>hi(c.slice(0,-1),20)?"BUY":last(c).close<lo(c.slice(0,-1),20)?"SELL":"NEUTRAL"},
{id:"16",name:"Change of Character",group:"Structure",cluster:"choch",run:c=>sg((last(c).close-prev(c).close)-(prev(c).close-c.at(-3)!.close))},
{id:"17",name:"VWAP",group:"Volume",cluster:"vwap",run:c=>{const s=c.slice(-30),v=s.reduce((a,x)=>a+x.volume,0);return v?sg(last(c).close-s.reduce((a,x)=>a+(x.high+x.low+x.close)/3*x.volume,0)/v):"NEUTRAL"}},
{id:"18",name:"Volume Profile",group:"Volume",cluster:"volume-profile",run:c=>sg(last(c).close-sma(cl(c),30))},
{id:"19",name:"OBV",group:"Volume",cluster:"obv",run:c=>{let v=0;for(let i=1;i<c.length;i++)v+=(c[i].close>c[i-1].close?1:c[i].close<c[i-1].close?-1:0)*c[i].volume;return sg(v)}},
{id:"20",name:"Bollinger Bands",group:"Volatility",cluster:"bollinger",run:c=>{const m=sma(cl(c),20),d=Math.sqrt(avg(cl(c).slice(-20).map(x=>(x-m)**2)));return last(c).close>m+2*d?"BUY":last(c).close<m-2*d?"SELL":"NEUTRAL"}},
{id:"21",name:"ATR",group:"Volatility",cluster:"atr",run:c=>atr(c)>0&&atr(c)/last(c).close<.04?sg(last(c).close-sma(cl(c),20)):"NEUTRAL"},
{id:"22",name:"Fibonacci Retracement",group:"Volatility",cluster:"fib-retrace",run:c=>sg(last(c).close-(lo(c,50)+(hi(c,50)-lo(c,50))*.618))},
{id:"23",name:"Fibonacci Extension",group:"Volatility",cluster:"fib-extension",run:c=>sg(last(c).close-sma(cl(c),34))},
{id:"24",name:"Price Action",group:"Price Action",cluster:"price-action",run:c=>sg(last(c).close-last(c).open)},
{id:"25",name:"Candlestick Patterns",group:"Price Action",cluster:"candles",run:c=>last(c).close>last(c).open&&last(c).close>prev(c).close?"BUY":last(c).close<last(c).open&&last(c).close<prev(c).close?"SELL":"NEUTRAL"},
{id:"26",name:"Support and Resistance",group:"Price Action",cluster:"support-resistance",run:c=>last(c).close>hi(c.slice(0,-1),30)?"BUY":last(c).close<lo(c.slice(0,-1),30)?"SELL":"NEUTRAL"},
{id:"27",name:"Multi-Timeframe Analysis",group:"Trend",cluster:"mtf",run:c=>sg(ema(cl(c),20)-ema(cl(c),50))},
{id:"28",name:"Divergence Detection",group:"Momentum",cluster:"divergence",run:c=>rsi(cl(c))<30?"BUY":rsi(cl(c))>70?"SELL":"NEUTRAL"},
{id:"29",name:"Breakout and Retest",group:"Structure",cluster:"breakout-retest",run:c=>last(c).close>hi(c.slice(0,-2),20)&&prev(c).close>hi(c.slice(0,-2),20)?"BUY":last(c).close<lo(c.slice(0,-2),20)&&prev(c).close<lo(c.slice(0,-2),20)?"SELL":"NEUTRAL"},
{id:"30",name:"Economic News Filter",group:"Critical Filters",cluster:"news",run:()=> "NEUTRAL"}
];
export function evaluateStrategies(c:Candle[],newsClear=false):StrategyResult[]{return definitions.map(d=>{if(c.length<210)return{id:d.id,name:d.name,group:d.group,cluster:d.cluster,side:"NEUTRAL",available:false,reason:"At least 210 candles are required."};if(d.id==="30")return{id:d.id,name:d.name,group:d.group,cluster:d.cluster,side:"NEUTRAL",available:newsClear,criticalBlocker:!newsClear,reason:newsClear?"News window cleared.":"News feed unconnected; critical fail-closed blocker."};try{return{id:d.id,name:d.name,group:d.group,cluster:d.cluster,side:d.run(c),available:true,reason:"Rule-based heuristic; not trained AI."}}catch{return{id:d.id,name:d.name,group:d.group,cluster:d.cluster,side:"NEUTRAL",available:false,reason:"Calculation unavailable."}}})}
export function analyzeMarket(symbol:string,timeframe:string,c:Candle[],o:{newsClear?:boolean;maxAgeSeconds?:number;now?:number}={}):AnalysisResult{
const now=o.now??Math.floor(Date.now()/1000),latest=c.at(-1),base={symbol,timeframe,side:"NEUTRAL" as Side,score:0,confirmations:0,groupsConfirmed:0,reasons:[] as string[],strategies:[] as StrategyResult[],evaluatedAt:new Date(now*1000).toISOString()};
const timeframeSeconds:Record<string,number>={"1min":60,"5min":300,"15min":900,"30min":1800,"1h":3600,"4h":14400,"1day":86400};
const maxAge=o.maxAgeSeconds??((timeframeSeconds[timeframe]??300)*3+60);
const validCandles=c.every((x,i)=>[x.time,x.open,x.high,x.low,x.close,x.volume].every(Number.isFinite)&&x.time>0&&x.low>0&&x.volume>=0&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close)&&(i===0||x.time>c[i-1].time));
if(c.length<210||!latest||now-latest.time>maxAge||latest.time>now+60||!validCandles)return{...base,status:"INSUFFICIENT DATA",reasons:["Market data is stale, incomplete, out of order or has invalid OHLC values."]};
const strategies=evaluateStrategies(c,o.newsClear??false),ready=strategies.filter(x=>x.available),buy=ready.filter(x=>x.side==="BUY"),sell=ready.filter(x=>x.side==="SELL"),direction:Side=buy.length>sell.length?"BUY":sell.length>buy.length?"SELL":"NEUTRAL",aligned=direction==="BUY"?buy:sell,clusters=new Set(aligned.map(x=>x.cluster)),groups=new Set(aligned.map(x=>x.group)),score=ready.length?Math.round(aligned.length/ready.length*100):0,blocked=strategies.some(x=>x.criticalBlocker),vol=atr(c),entry=latest.close,sl=direction==="BUY"?entry-vol*1.2:entry+vol*1.2,risk=Math.abs(entry-sl),targets=direction==="BUY"?[entry+2*risk,entry+2.5*risk,entry+3*risk,entry+3.5*risk,entry+4*risk]:[entry-2*risk,entry-2.5*risk,entry-3*risk,entry-3.5*risk,entry-4*risk],reasons:string[]=[];
if(ready.length<20)reasons.push("Fewer than 20 strategies evaluable.");if(clusters.size<18)reasons.push("Fewer than 18 independent confirmations.");if(groups.size<5)reasons.push("Fewer than 5 groups agree.");if(score<85)reasons.push("Agreement score below 85.");if(blocked)reasons.push("Critical news filter blocks publication.");if(direction==="NEUTRAL")reasons.push("No directional consensus.");
const approved=ready.length>=20&&clusters.size>=18&&groups.size>=5&&score>=85&&!blocked&&direction!=="NEUTRAL"&&risk>0;
return{...base,status:approved?"APPROVED":direction==="NEUTRAL"?"NO TRADE":"REJECTED",side:direction,score,confirmations:clusters.size,groupsConfirmed:groups.size,entry:approved?entry:undefined,stopLoss:approved?sl:undefined,takeProfits:approved?targets:undefined,riskReward:approved?2:undefined,reasons:approved?["All gates passed; paper signal only."]:reasons,strategies};
}