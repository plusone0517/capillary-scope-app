import {expect,it} from "vitest";
import {newPatientOwner,ownSalonIds} from "./access";
import {officeFor} from "./consentText";

it("manager and salon staff keep their own office",()=>{
  for(const role of ["manager","staff"] as const){
    const owner=newPatientOwner({role,salonId:"shop"});
    expect(owner.salonIds).toEqual(["shop"]);
    expect(officeFor(owner.salonIds,{name:"サロン甲"})?.name).toBe("サロン甲");
    expect(()=>newPatientOwner({role,salonId:null})).toThrow();
  }
});
it("admin always registers with Medipro even with a retained salon setting",()=>{
  for(const salonId of [null,"shop"]){
    const owner=newPatientOwner({role:"admin",salonId});
    expect(owner).toEqual({companyOwned:true,salonIds:[]});
    expect(ownSalonIds({role:"admin",salonId})).toEqual([]);
    expect(officeFor(owner.salonIds,{name:"サロン甲"})?.name).toBe("メディプロ医薬株式会社");
  }
});
