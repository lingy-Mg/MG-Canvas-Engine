/** Resident backing pixels, shared by one editor's previews. A worker may
 * check capacity before decoding, but only the accepted surface is charged. */
export class PreviewBudget{
  readonly limit:number;
  private used=0;
  constructor(limit=8_000_000){this.limit=limit;}
  get pixels(){return this.used;}
  fits(size:number){return Number.isSafeInteger(size)&&size>=0&&this.used+size<=this.limit;}
  reserve(size:number){
    if(!this.fits(size))return false;
    this.used+=size;
    return true;
  }
  release(size:number){this.used-=size;}
}
