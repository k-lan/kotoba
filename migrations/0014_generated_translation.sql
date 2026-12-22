UPDATE cards SET definition=substr(definition,1,instr(definition,char(10)||char(10))-1)
  WHERE id GLOB 'gen-*' AND instr(definition,char(10)||char(10))>1
    AND definition=(SELECT raw->>'$.definition' FROM contexts WHERE id=cards.id);
