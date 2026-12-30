import {z} from "zod";
export interface Candle{time:number;open:number;high:number;low:number;close:number;volume:number}
const schema=z.object({message:z.string().optional(),values:z.array(z.object({datetime:z.string(),open:z.string(),high:z.string(),low:z.string(),close:z.string(),volume:z.string().optional()})).optional()});
export class MarketDataError extends Error{constructor(message:string,public code:string){super(message)}}
export class TwelveDataClient{
constructor(private key=process.env.TWELVE_DATA_API_KEY??"",private base=process.env.TWELVE_DATA_BASE_URL??"https://api.twelvedata.com"){}
async candles(symbol:string,interval="5min",outputsize=300):Promise<Candle[]>{
if(!this.key)throw new MarketDataError("Twelve Data API key is not configured","MISSING_API_KEY");
if(!/^[A-Z0-9/._-]{2,30}$/i.test(symbol))throw new MarketDataError("Invalid symbol","INVALID_SYMBOL");
const u=new URL("/time_series",this.base);u.search=new URLSearchParams({symbol,interval,outputsize:String(Math.min(Math.max(outputsize,50),5000)),timezone:"UTC",apikey:this.key,format:"JSON"}).toString();
const r=await fetch(u,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw new MarketDataError("Twelve Data HTTP "+r.status,"UPSTREAM_HTTP");
const p=schema.safeParse(await r.json());if(!p.success)throw new MarketDataError("Invalid Twelve Data response","INVALID_RESPONSE");
if(!p.data.values?.length)throw new MarketDataError(p.data.message??"No candle data","NO_DATA");
const parsed=p.data.values.map(v=>({time:Math.floor(Date.parse(v.datetime.replace(" ","T")+"Z")/1000),open:+v.open,high:+v.high,low:+v.low,close:+v.close,volume:+(v.volume??0)}));
const valid=parsed.filter(c=>[c.time,c.open,c.high,c.low,c.close,c.volume].every(Number.isFinite)&&c.time>0&&c.open>0&&c.close>0&&c.low>0&&c.volume>=0&&c.high>=Math.max(c.open,c.close)&&c.low<=Math.min(c.open,c.close)&&c.high>=c.low);
const unique=new Map<number,Candle>();for(const candle of valid)unique.set(candle.time,candle);
const rows=[...unique.values()].sort((a,b)=>a.time-b.time);
if(rows.length<50)throw new MarketDataError("Insufficient valid, unique OHLC candles","INSUFFICIENT_DATA");return rows;
}
async search(query:string){if(!this.key)throw new MarketDataError("Twelve Data API key is not configured","MISSING_API_KEY");const u=new URL("/symbol_search",this.base);u.search=new URLSearchParams({symbol:query,apikey:this.key}).toString();const r=await fetch(u,{signal:AbortSignal.timeout(12000)});if(!r.ok)throw new MarketDataError("Twelve Data HTTP "+r.status,"UPSTREAM_HTTP");return r.json();}
}