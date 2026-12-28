/** Resident backing pixels, shared by one editor's previews. A worker may
 * check capacity before decoding, but only the accepted surface is charged. */
export class PreviewBudget{
  private capacity:number;
  private used=0;
  constructor(limit=8_000_000){this.capacity=limit;}
  get limit(){return this.capacity;}
  resize(limit:number){
    if(!Number.isSafeInteger(limit)||limit<this.used)throw new RangeError("Release previews before shrinking the budget");
    this.capacity=limit;
  }
  get pixels(){return this.used;}
  fits(size:number){return Number.isSafeInteger(size)&&size>=0&&this.used+size<=this.limit;}
  reserve(size:number){
    if(!this.fits(size))return false;
    this.used+=size;
    return true;
  }
  release(size:number){this.used-=size;}
}
